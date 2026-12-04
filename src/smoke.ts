/**
 * Teste completo do conector, falando MCP com o servidor como um cliente de IA faria.
 * Cria registros "TESTE MCP", testa leitura, criação, edição e exclusão, e APAGA tudo no final.
 * Uso: npm run smoke            (leitura + escrita)
 *      npm run smoke -- --read  (somente leitura)
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const readOnly = process.argv.includes("--read");

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [new URL("./index.js", import.meta.url).pathname],
  env: process.env as Record<string, string>,
});
const client = new Client({ name: "astrea-smoke", version: "0.2.0" });
await client.connect(transport);

const results: { tool: string; ok: boolean; note?: string }[] = [];
const cleanup: (() => Promise<unknown>)[] = [];

async function call(tool: string, args: Record<string, unknown> = {}, check?: (d: any) => string | void): Promise<any> {
  let res: any;
  try {
    res = await client.callTool({ name: tool, arguments: args });
  } catch (e) {
    res = { isError: true, content: [{ text: String(e) }] };
  }
  const text: string = res.content?.[0]?.text ?? "";
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  let ok = !res.isError;
  let note: string | undefined;
  if (ok && check) {
    const problem = check(data);
    if (problem) {
      ok = false;
      note = problem;
    }
  }
  results.push({ tool, ok, note: note ?? (ok ? undefined : text.slice(0, 300)) });
  console.log(`${ok ? "OK  " : "ERRO"} ${tool}${note ? ` -> ${note}` : ""}${!ok && !note ? ` -> ${text.slice(0, 300)}` : ""}`);
  return ok ? data : undefined;
}

const tools = await client.listTools();
console.log(`Ferramentas expostas: ${tools.tools.length}\n`);

// ---------- Leitura ----------
console.log("== Leitura ==");
const me = await call("astrea_whoami", {}, (d) => (d?.id ? undefined : "sem id"));
await call("astrea_list_users", {}, (d) => (Array.isArray(d) ? undefined : "não é lista"));
await call("astrea_list_cases", {}, (d) => (Array.isArray(d?.cases) ? undefined : "sem cases"));
await call("astrea_list_contacts", {}, (d) => (Array.isArray(d?.contacts) ? undefined : "sem contacts"));
await call("astrea_list_task_lists", {}, (d) => (Array.isArray(d?.taskLists) ? undefined : "sem taskLists"));
for (const status of ["RECEIVED", "ASSIGNED", "REJECTED"]) {
  await call("astrea_list_clippings", { status }, (d) => (Array.isArray(d?.clippings) ? undefined : "sem clippings"));
}
await call("astrea_find_contact_by_document", { document: "00000000000" }, (d) => ("hasContact" in (d ?? {}) ? undefined : "formato inesperado"));

if (!readOnly && me) {
  try {
    console.log("\n== Escrita (registros TESTE MCP, removidos no final) ==");
    const contact = await call("astrea_create_contact", { name: "TESTE MCP Contato", email: "teste-mcp@example.com" }, (d) => (d?.id ? undefined : "sem id"));
    if (contact?.id) {
      cleanup.push(() => client.callTool({ name: "astrea_delete_contact", arguments: { contactId: contact.id } }));
      await call("astrea_update_contact", { contactId: contact.id, name: "TESTE MCP Contato (editado)" });
      await call("astrea_get_contact", { contactId: contact.id }, (d) => (d?.name === "TESTE MCP Contato (editado)" ? undefined : `nome = ${d?.name}`));
      await call("astrea_list_contacts", { text: "TESTE MCP" }, (d) => (d?.contacts?.length ? undefined : "contato não encontrado na busca"));

      const kase = await call("astrea_create_case", { title: "TESTE MCP Caso", customerId: contact.id, description: "teste do conector" }, (d) => (d?.id ? undefined : "sem id"));
      if (kase?.id) {
        cleanup.unshift(() => client.callTool({ name: "astrea_delete_case", arguments: { caseId: kase.id } }));
        await call("astrea_update_case", { caseId: kase.id, title: "TESTE MCP Caso (editado)" });
        await call("astrea_get_case", { caseId: kase.id }, (d) => (d?.title === "TESTE MCP Caso (editado)" ? undefined : `título = ${d?.title}`));
        await call("astrea_get_case_customers", { caseId: kase.id }, (d) => (d?.[0]?.id ? undefined : "sem clientes"));
        await call("astrea_search", { text: "TESTE MCP" }, (d) => (d?.resultList?.length ? undefined : "nada encontrado"));

        // Tarefa
        const task = await call("astrea_create_task", { description: "TESTE MCP Tarefa", caseId: kase.id }, (d) => (d?.id ? undefined : "sem id"));
        if (task?.id) {
          await call("astrea_update_task", { taskId: task.id, description: "TESTE MCP Tarefa (editada)" }, (d) => (d?.description?.includes("editada") ? undefined : "descrição não mudou"));
          await call("astrea_set_task_done", { taskId: task.id, done: true });
          await call("astrea_get_task", { taskId: task.id }, (d) => (d?.done === true ? undefined : `done = ${d?.done}`));
          await call("astrea_set_task_done", { taskId: task.id, done: false });
          await call("astrea_list_case_events", { caseId: kase.id, type: "TASK" }, (d) => (d?.response?.length ? undefined : "tarefa não listada no caso"));
          await call("astrea_delete_task", { taskId: task.id }, (d) => (d?.trashCanId ? undefined : "sem confirmação"));
        }

        // Compromisso
        const appt = await call("astrea_create_appointment", { description: "TESTE MCP Compromisso", date: "2030-01-15", start: "10:00", end: "11:00", caseId: kase.id }, (d) => (d?.id ? undefined : "sem id"));
        if (appt?.id) {
          await call("astrea_update_appointment", { appointmentId: appt.id, description: "TESTE MCP Compromisso (editado)", date: "2030-01-15", start: "14:00", end: "15:00", caseId: kase.id }, (d) => (d?.time === "14:00 - 15:00" ? undefined : `horário = ${d?.time}`));
          await call("astrea_get_appointment", { appointmentId: appt.id }, (d) => (d?.description?.includes("editado") ? undefined : "não editado"));
          await call("astrea_list_case_events", { caseId: kase.id, type: "APPOINTMENT" });
          await call("astrea_delete_appointment", { appointmentId: appt.id });
        }

        // Andamento
        const hist = await call("astrea_add_history", { caseId: kase.id, text: "TESTE MCP Andamento" }, (d) => (d?.id ? undefined : "sem id"));
        if (hist?.id) {
          await call("astrea_update_history", { historyId: hist.id, caseId: kase.id, text: "TESTE MCP Andamento (editado)" }, (d) => (d?.description?.includes("editado") ? undefined : "não editado"));
          await call("astrea_get_history", { historyId: hist.id });
          await call("astrea_get_case_history", { caseId: kase.id }, (d) => (Array.isArray(d?.historicals) ? undefined : "sem historicals"));
          await call("astrea_delete_history", { historyId: hist.id });
        }
      }
    }
  } finally {
    console.log("\n== Limpeza ==");
    for (const fn of cleanup) {
      const r: any = await fn().catch((e) => ({ isError: true, content: [{ text: String(e) }] }));
      const t = r?.content?.[0]?.text ?? "";
      const name = t.match(/"deleted": "(\d+)"/)?.[1] ?? "";
      console.log(`${r?.isError ? "ERRO" : "OK  "} limpeza ${name} ${r?.isError ? t.slice(0, 200) : ""}`);
      results.push({ tool: "limpeza", ok: !r?.isError });
    }
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} OK =====`);
for (const f of failed) console.log(`ERRO ${f.tool}: ${f.note ?? ""}`);
await client.close();
process.exit(failed.length ? 1 : 0);
