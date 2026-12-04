#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { AstreaClient, AstreaError, redact } from "./client.js";

const client = AstreaClient.fromEnv();

const server = new McpServer({ name: "astrea", version: "0.1.0" });

const enc = encodeURIComponent;

function ok(data: unknown) {
  const text = typeof data === "string" ? data : JSON.stringify(data ?? null, null, 2);
  return { content: [{ type: "text" as const, text }] };
}

function fail(err: unknown) {
  const msg =
    err instanceof AstreaError
      ? `${err.message}${err.body ? `\n${JSON.stringify(err.body).slice(0, 2000)}` : ""}`
      : err instanceof Error
        ? err.message
        : String(err);
  return { content: [{ type: "text" as const, text: msg }], isError: true };
}

async function run(fn: () => Promise<unknown>) {
  try {
    return ok(await fn());
  } catch (e) {
    return fail(e);
  }
}

async function userIdOr(id?: string): Promise<string> {
  if (id) return id;
  const s = await client.getSession();
  if (!s.userId) throw new Error("Não foi possível descobrir o userId da sessão; informe userId.");
  return s.userId;
}

const readOnly = { readOnlyHint: true, openWorldHint: true } as const;

// ---------- Sessão ----------

server.registerTool(
  "astrea_whoami",
  {
    title: "Usuário logado",
    description: "Mostra os dados do usuário autenticado no Astrea (sem o token de sessão).",
    inputSchema: {},
    annotations: readOnly,
  },
  () => run(async () => redact((await client.getSession()).user)),
);

server.registerTool(
  "astrea_list_active_users",
  {
    title: "Usuários ativos do escritório",
    description: "Lista os usuários ativos do escritório (úteis como responsáveis por tarefas/prazos).",
    inputSchema: {},
    annotations: readOnly,
  },
  () => run(() => client.request("GET", "/suggests/active-users")),
);

// ---------- Processos / casos ----------

server.registerTool(
  "astrea_query_cases",
  {
    title: "Buscar processos e casos",
    description:
      "Consulta a lista de processos/casos (POST /case/query). O corpo é repassado como está; " +
      "use os mesmos filtros que o app web envia (ex.: { userId, query, limit, cursor }).",
    inputSchema: { filters: z.record(z.any()).default({}).describe("Corpo JSON da consulta") },
    annotations: readOnly,
  },
  ({ filters }) =>
    run(async () => {
      const body = { userId: (await client.getSession()).userId, limit: 20, ...filters };
      return client.request("POST", "/case/query", body);
    }),
);

server.registerTool(
  "astrea_get_case",
  {
    title: "Detalhes do processo/caso",
    description: "Retorna os detalhes de um processo ou caso pelo ID (GET /case/:id/details).",
    inputSchema: { caseId: z.string().describe("ID do processo/caso no Astrea") },
    annotations: readOnly,
  },
  ({ caseId }) => run(() => client.request("GET", `/case/${enc(caseId)}/details`)),
);

server.registerTool(
  "astrea_get_case_customers",
  {
    title: "Clientes do processo/caso",
    description: "Lista os clientes vinculados a um processo/caso.",
    inputSchema: { caseId: z.string() },
    annotations: readOnly,
  },
  ({ caseId }) => run(() => client.request("GET", `/case/${enc(caseId)}/customers`)),
);

server.registerTool(
  "astrea_get_case_history",
  {
    title: "Andamentos do processo (resumo)",
    description: "Resumo do histórico/andamentos de um processo ou caso.",
    inputSchema: { caseId: z.string() },
    annotations: readOnly,
  },
  ({ caseId }) => run(() => client.request("GET", `/historical/${enc(caseId)}/resume`)),
);

server.registerTool(
  "astrea_query_history",
  {
    title: "Consultar históricos",
    description:
      "Consulta históricos/andamentos com filtros (POST /historical/query-history). Corpo repassado como está.",
    inputSchema: { filters: z.record(z.any()).default({}) },
    annotations: readOnly,
  },
  ({ filters }) => run(() => client.request("POST", "/historical/query-history", filters)),
);

server.registerTool(
  "astrea_get_case_tasks",
  {
    title: "Tarefas do processo/caso",
    description: "Lista as tarefas de um processo/caso para um usuário (padrão: usuário logado).",
    inputSchema: { caseId: z.string(), userId: z.string().optional() },
    annotations: readOnly,
  },
  ({ caseId, userId }) =>
    run(async () => client.request("GET", `/tasks/case/${enc(caseId)}/user/${enc(await userIdOr(userId))}`)),
);

server.registerTool(
  "astrea_get_case_appointments",
  {
    title: "Compromissos do processo/caso",
    description: "Lista os compromissos/agenda vinculados a um processo/caso.",
    inputSchema: { caseId: z.string() },
    annotations: readOnly,
  },
  ({ caseId }) => run(() => client.request("GET", `/appointments/case/${enc(caseId)}`)),
);

// ---------- Contatos ----------

server.registerTool(
  "astrea_get_contact",
  {
    title: "Detalhes do contato",
    description: "Retorna os detalhes de um contato/cliente pelo ID.",
    inputSchema: { contactId: z.string() },
    annotations: readOnly,
  },
  ({ contactId }) => run(() => client.request("GET", `/contact/${enc(contactId)}/details`)),
);

server.registerTool(
  "astrea_find_contact_by_document",
  {
    title: "Buscar contato por CPF/CNPJ",
    description: "Procura contatos pelo número de documento (CPF/CNPJ, só dígitos).",
    inputSchema: { docNumber: z.string() },
    annotations: readOnly,
  },
  ({ docNumber }) =>
    run(() => client.request("GET", `/contact/query/doc/${enc(docNumber.replace(/\D/g, ""))}`)),
);

// ---------- Publicações (clippings) ----------

server.registerTool(
  "astrea_list_clippings",
  {
    title: "Publicações / intimações",
    description:
      "Lista publicações (clippings) por status para um usuário (padrão: usuário logado). " +
      "Status comuns: NEW, READ, DISCARDED.",
    inputSchema: { status: z.string().default("NEW"), userId: z.string().optional() },
    annotations: readOnly,
  },
  ({ status, userId }) =>
    run(async () =>
      client.request("GET", `/clippings/status/${enc(status)}/user/${enc(await userIdOr(userId))}`),
    ),
);

server.registerTool(
  "astrea_get_clipping",
  {
    title: "Detalhe da publicação",
    description: "Retorna uma publicação (clipping) pelo ID.",
    inputSchema: { clippingId: z.string() },
    annotations: readOnly,
  },
  ({ clippingId }) => run(() => client.request("GET", `/clippings/${enc(clippingId)}`)),
);

// ---------- Acesso genérico ----------

server.registerTool(
  "astrea_request",
  {
    title: "Chamada genérica à API REST do Astrea",
    description:
      "Faz uma chamada autenticada a qualquer rota da API REST v2 do Astrea (base: /api/v2). " +
      "Ex.: GET /deadlines, POST /contact/query/user. Métodos diferentes de GET ALTERAM dados no Astrea: " +
      "confirme com o usuário antes de usá-los.",
    inputSchema: {
      method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
      path: z.string().describe("Caminho relativo a /api/v2, ex.: /case/123/details"),
      query: z.record(z.any()).optional(),
      body: z.any().optional(),
    },
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  ({ method, path, query, body }) => run(() => client.request(method, path, body, { query })),
);

server.registerTool(
  "astrea_endpoint",
  {
    title: "Chamada a método do Cloud Endpoints do Astrea",
    description:
      "Chama um método legado em /_ah/api/<api>/v1/<método> (ex.: api 'folders'). " +
      "Pode alterar dados: confirme com o usuário antes de usar para escrita.",
    inputSchema: {
      api: z.string().describe("Nome da API, ex.: folders, astrea"),
      method: z.string().describe("Caminho do método após /v1/"),
      httpMethod: z.enum(["GET", "POST", "PUT", "DELETE"]).default("POST"),
      query: z.record(z.any()).optional(),
      body: z.any().optional(),
    },
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  ({ api, method, httpMethod, query, body }) =>
    run(() => client.endpoint(api, method, body, httpMethod, query)),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  const shutdown = async () => {
    await client.logout().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
