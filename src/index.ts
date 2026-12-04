#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { AstreaClient, AstreaError, redact } from "./client.js";
import { Astrea } from "./astrea.js";

const client = AstreaClient.fromEnv();
const astrea = new Astrea(client);

const server = new McpServer({ name: "astrea", version: "0.2.0" });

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

const READ = { readOnlyHint: true, openWorldHint: true } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: true } as const;
const DELETE = { readOnlyHint: false, destructiveHint: true, openWorldHint: true } as const;

const id = (what: string) => z.string().describe(`ID ${what} no Astrea`);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Data no formato AAAA-MM-DD");
const time = z.string().regex(/^\d{2}:\d{2}$/).describe("Hora no formato HH:MM (horário de Brasília)");

function tool<S extends z.ZodRawShape>(
  name: string,
  title: string,
  description: string,
  inputSchema: S,
  annotations: typeof READ | typeof WRITE | typeof DELETE,
  fn: (args: z.objectOutputType<S, z.ZodTypeAny>) => Promise<unknown>,
) {
  (server.registerTool as any)(name, { title, description, inputSchema, annotations }, (args: any) => run(() => fn(args)));
}

// ======================= Geral =======================

tool("astrea_whoami", "Usuário logado", "Dados do usuário autenticado no Astrea (sem tokens).", {}, READ,
  async () => redact((await client.getSession()).user));

tool("astrea_list_users", "Usuários do escritório",
  "Lista os usuários ativos do escritório (IDs usados como responsáveis).", {}, READ,
  () => astrea.listUsers());

tool("astrea_search", "Busca geral",
  "Busca por texto em processos, casos, contatos (nome ou CPF/CNPJ), tarefas, prazos, compromissos e audiências. " +
  "Retorna objectId e type (C_CASE, C_CONTACT, ...).",
  { text: z.string().min(1), limit: z.number().int().min(1).max(50).default(15) }, READ,
  ({ text, limit }) => astrea.search(text, limit));

// ======================= Processos e casos =======================

tool("astrea_list_cases", "Listar processos e casos",
  "Lista processos e casos do escritório, ordenados pela última movimentação. Use `cursor` da resposta para paginar.",
  {
    status: z.enum(["Active", "Inactive"]).default("Active"),
    limit: z.number().int().min(1).max(100).default(30),
    cursor: z.string().optional(),
  }, READ,
  (a) => astrea.listCases(a));

tool("astrea_get_case", "Detalhes do processo/caso", "Detalhes de um processo ou caso.",
  { caseId: id("do processo/caso") }, READ, ({ caseId }) => astrea.getCase(caseId));

tool("astrea_get_case_customers", "Clientes do processo/caso", "Clientes vinculados a um processo/caso.",
  { caseId: id("do processo/caso") }, READ, ({ caseId }) => astrea.getCaseCustomers(caseId));

tool("astrea_list_case_events", "Atividades do processo/caso",
  "Lista tarefas, compromissos, prazos ou audiências de um processo/caso.",
  {
    caseId: id("do processo/caso"),
    type: z.enum(["TASK", "APPOINTMENT", "DEADLINE", "HEARING"]).describe("TASK=tarefas, APPOINTMENT=compromissos, DEADLINE=prazos, HEARING=audiências"),
    cursor: z.string().optional(),
  }, READ,
  ({ caseId, type, cursor }) => astrea.listCaseEvents(caseId, type, cursor));

tool("astrea_create_case", "Criar caso",
  "Cria um caso (não judicial) vinculado a um cliente. O caso é criado como privado.",
  {
    title: z.string().min(1),
    customerId: id("do contato cliente"),
    description: z.string().optional(),
    observation: z.string().optional(),
    responsibleId: z.string().optional().describe("ID do usuário responsável (padrão: você)"),
  }, WRITE,
  (a) => astrea.createCase(a));

tool("astrea_update_case", "Editar processo/caso",
  "Altera título, descrição, observações ou responsável de um processo/caso. Campos omitidos não mudam.",
  {
    caseId: id("do processo/caso"),
    title: z.string().optional(),
    description: z.string().optional(),
    observation: z.string().optional(),
    responsibleId: z.string().optional(),
  }, WRITE,
  ({ caseId, ...changes }) => astrea.updateCase(caseId, changes));

tool("astrea_delete_case", "Excluir processo/caso",
  "Exclui um processo/caso. AÇÃO DESTRUTIVA: confirme com o usuário antes.",
  { caseId: id("do processo/caso") }, DELETE, ({ caseId }) => astrea.deleteCase(caseId));

// ======================= Andamentos =======================

tool("astrea_get_case_history", "Andamentos do processo/caso",
  "Histórico de andamentos (automáticos e manuais) de um processo/caso.",
  { caseId: id("do processo/caso") }, READ, ({ caseId }) => astrea.getCaseHistory(caseId));

tool("astrea_get_history", "Detalhe do andamento", "Retorna um andamento pelo ID.",
  { historyId: id("do andamento") }, READ, ({ historyId }) => astrea.getHistory(historyId));

tool("astrea_add_history", "Adicionar andamento manual",
  "Registra um andamento (histórico manual) em um processo/caso. Data/hora padrão: agora.",
  { caseId: id("do processo/caso"), text: z.string().min(1), date: date.optional(), time: time.optional() }, WRITE,
  (a) => astrea.saveHistory(a));

tool("astrea_update_history", "Editar andamento manual",
  "Altera o texto/data de um andamento manual existente.",
  { historyId: id("do andamento"), caseId: id("do processo/caso"), text: z.string().min(1), date: date.optional(), time: time.optional() }, WRITE,
  ({ historyId, ...a }) => astrea.saveHistory({ ...a, id: historyId }));

tool("astrea_delete_history", "Excluir andamento",
  "Exclui um andamento. AÇÃO DESTRUTIVA: confirme com o usuário antes.",
  { historyId: id("do andamento") }, DELETE, ({ historyId }) => astrea.deleteHistory(historyId));

// ======================= Contatos =======================

tool("astrea_list_contacts", "Listar/buscar contatos",
  "Lista contatos do escritório, opcionalmente filtrando por texto (nome, apelido, nome fantasia).",
  { text: z.string().default(""), limit: z.number().int().min(1).max(100).default(30), cursor: z.string().optional() }, READ,
  ({ text, limit, cursor }) => astrea.listContacts(text, { limit, cursor }));

tool("astrea_get_contact", "Detalhes do contato", "Detalhes de um contato.",
  { contactId: id("do contato") }, READ, ({ contactId }) => astrea.getContact(contactId));

tool("astrea_find_contact_by_document", "Contato por CPF/CNPJ", "Procura contato pelo CPF/CNPJ.",
  { document: z.string().min(11) }, READ, ({ document }) => astrea.findContactByDocument(document));

tool("astrea_create_contact", "Criar contato", "Cria um contato (pessoa física ou jurídica).",
  {
    name: z.string().min(1),
    kind: z.enum(["PERSON", "COMPANY"]).default("PERSON").describe("PERSON=pessoa física, COMPANY=pessoa jurídica"),
    email: z.string().email().optional(),
    phone: z.string().optional(),
  }, WRITE,
  (a) => astrea.createContact(a));

tool("astrea_update_contact", "Editar contato",
  "Altera nome, e-mail ou telefone de um contato. E-mail/telefone informados substituem os atuais.",
  { contactId: id("do contato"), name: z.string().optional(), email: z.string().email().optional(), phone: z.string().optional() }, WRITE,
  ({ contactId, ...c }) => astrea.updateContact(contactId, c));

tool("astrea_delete_contact", "Excluir contato",
  "Exclui um contato (o Astrea recusa se ele estiver vinculado a processos). AÇÃO DESTRUTIVA: confirme antes.",
  { contactId: id("do contato") }, DELETE, ({ contactId }) => astrea.deleteContact(contactId));

// ======================= Tarefas =======================

tool("astrea_list_task_lists", "Listas de tarefas", "Listas de tarefas do usuário.", {}, READ,
  () => astrea.listTaskLists());

tool("astrea_get_task", "Detalhe da tarefa", "Detalhes e comentários de uma tarefa.",
  { taskId: id("da tarefa") }, READ, ({ taskId }) => astrea.getTask(taskId));

tool("astrea_create_task", "Criar tarefa",
  "Cria uma tarefa, opcionalmente vinculada a um processo/caso. Prioridade: 2 = baixa (padrão).",
  {
    description: z.string().min(1),
    dueDate: date.optional().describe("Data (AAAA-MM-DD); padrão: hoje"),
    caseId: z.string().optional(),
    responsibleId: z.string().optional(),
    priority: z.number().int().min(0).max(3).optional(),
    taskListId: z.string().optional(),
  }, WRITE,
  (a) => astrea.createTask(a));

tool("astrea_update_task", "Editar tarefa", "Altera descrição, data, responsável ou prioridade de uma tarefa.",
  {
    taskId: id("da tarefa"),
    description: z.string().optional(),
    dueDate: date.optional(),
    responsibleId: z.string().optional(),
    priority: z.number().int().min(0).max(3).optional(),
  }, WRITE,
  ({ taskId, ...c }) => astrea.updateTask(taskId, c));

tool("astrea_set_task_done", "Concluir/reabrir tarefa", "Marca uma tarefa como concluída (done=true) ou reabre (done=false).",
  { taskId: id("da tarefa"), done: z.boolean().default(true) }, WRITE,
  ({ taskId, done }) => astrea.setTaskDone(taskId, done));

tool("astrea_delete_task", "Excluir tarefa",
  "Exclui uma tarefa (vai para a lixeira do Astrea). AÇÃO DESTRUTIVA: confirme antes.",
  { taskId: id("da tarefa") }, DELETE, ({ taskId }) => astrea.deleteTask(taskId));

// ======================= Compromissos =======================

const appointmentShape = {
  description: z.string().min(1).describe("Título do compromisso"),
  date,
  start: time.optional().describe("Início HH:MM (padrão 09:00)"),
  end: time.optional().describe("Fim HH:MM (padrão = início)"),
  allDay: z.boolean().optional(),
  caseId: z.string().optional(),
  details: z.string().optional().describe("Observações"),
  address: z.string().optional(),
  responsibleId: z.string().optional(),
};

tool("astrea_get_appointment", "Detalhe do compromisso", "Detalhes de um compromisso da agenda.",
  { appointmentId: id("do compromisso") }, READ, ({ appointmentId }) => astrea.getAppointment(appointmentId));

tool("astrea_create_appointment", "Criar compromisso", "Cria um compromisso (evento) na agenda.",
  appointmentShape, WRITE, (a) => astrea.createAppointment(a));

tool("astrea_update_appointment", "Editar compromisso",
  "Regrava um compromisso existente com os dados informados (informe todos os campos desejados).",
  { appointmentId: id("do compromisso"), ...appointmentShape }, WRITE,
  ({ appointmentId, ...a }) => astrea.updateAppointment(appointmentId, a));

tool("astrea_delete_appointment", "Excluir compromisso",
  "Exclui um compromisso da agenda. AÇÃO DESTRUTIVA: confirme antes.",
  { appointmentId: id("do compromisso") }, DELETE, ({ appointmentId }) => astrea.deleteAppointment(appointmentId));

// ======================= Publicações =======================

tool("astrea_list_clippings", "Publicações / intimações",
  "Lista publicações. Status: RECEIVED (recebidas), ASSIGNED (vinculadas), REJECTED (descartadas).",
  {
    status: z.enum(["RECEIVED", "ASSIGNED", "REJECTED"]).default("RECEIVED"),
    page: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(100).default(30),
    caseId: z.string().optional(),
  }, READ,
  ({ status, ...o }) => astrea.listClippings(status, o));

// ======================= Acesso genérico =======================

tool("astrea_request", "Chamada genérica (API REST v2)",
  "Chamada autenticada a qualquer rota de /api/v2 do Astrea. Métodos diferentes de GET ALTERAM dados: confirme antes.",
  {
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
    path: z.string().describe("Caminho relativo a /api/v2, ex.: /case/123/customers"),
    query: z.record(z.any()).optional(),
    body: z.any().optional(),
  }, DELETE,
  ({ method, path, query, body }) => client.request(method, path, body, { query }));

tool("astrea_endpoint", "Chamada genérica (Cloud Endpoints)",
  "Chama /_ah/api/<api>/v1/<método> (APIs: folders, calendar, workspace, contacts, histories, clippings, users...). " +
  "Pode alterar dados: confirme antes.",
  {
    api: z.string(),
    method: z.string().describe("Nome do método, ex.: getCaseById"),
    httpMethod: z.enum(["GET", "POST", "PUT", "DELETE"]).default("POST"),
    query: z.record(z.any()).optional(),
    body: z.any().optional(),
  }, DELETE,
  ({ api, method, httpMethod, query, body }) => client.endpoint(api, method, body, httpMethod, query));

async function main() {
  await server.connect(new StdioServerTransport());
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
