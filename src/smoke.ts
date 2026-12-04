/**
 * Teste de fumaça: sobe o servidor MCP e chama as ferramentas de LEITURA,
 * mostrando se cada uma funcionou e um trecho da resposta.
 * Uso: npm run smoke
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [new URL("./index.js", import.meta.url).pathname],
  env: process.env as Record<string, string>,
});
const client = new Client({ name: "astrea-smoke", version: "0.1.0" });
await client.connect(transport);

const results: { tool: string; ok: boolean }[] = [];

async function call(tool: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const res: any = await client.callTool({ name: tool, arguments: args });
  const text: string = res.content?.[0]?.text ?? "";
  const ok = !res.isError;
  results.push({ tool, ok });
  console.log(`\n${ok ? "OK  " : "ERRO"} ${tool} ${JSON.stringify(args)}`);
  console.log(text.slice(0, 700) + (text.length > 700 ? `\n... (${text.length} caracteres)` : ""));
  if (!ok) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Procura o primeiro objeto com `id` dentro de uma resposta qualquer. */
function firstId(data: unknown, depth = 0): string | undefined {
  if (!data || typeof data !== "object" || depth > 4) return undefined;
  if (Array.isArray(data)) {
    for (const item of data) {
      const id = firstId(item, depth + 1);
      if (id) return id;
    }
    return undefined;
  }
  const o = data as Record<string, unknown>;
  for (const v of Object.values(o)) {
    if (Array.isArray(v)) {
      const id = firstId(v, depth + 1);
      if (id) return id;
    }
  }
  if (depth > 0 && (typeof o.id === "string" || typeof o.id === "number")) return String(o.id);
  return undefined;
}

const tools = await client.listTools();
console.log(`Ferramentas expostas: ${tools.tools.length}`);

await call("astrea_whoami");
await call("astrea_list_active_users");
const cases = await call("astrea_query_cases", { filters: {} });
for (const status of ["NEW", "READ"]) await call("astrea_list_clippings", { status });

const caseId = firstId(cases);
if (caseId) {
  await call("astrea_get_case", { caseId });
  await call("astrea_get_case_customers", { caseId });
  await call("astrea_get_case_history", { caseId });
  await call("astrea_get_case_tasks", { caseId });
  await call("astrea_get_case_appointments", { caseId });
} else {
  console.log("\n(nenhum processo encontrado em astrea_query_cases; testes por processo pulados)");
}

console.log("\n===== Resumo =====");
for (const r of results) console.log(`${r.ok ? "OK  " : "ERRO"} ${r.tool}`);
await client.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
