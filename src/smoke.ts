/**
 * Teste completo do conector, falando MCP com o servidor como um cliente de IA faria.
 * Cria registros "TESTE MCP", testa leitura, criação, edição e exclusão, e APAGA tudo no final.
 * Uso: npm run smoke            (leitura + escrita)
 *      npm run smoke -- --read  (somente leitura)
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const readOnly = process.argv.includes("--read");
const cleanupOnly = process.argv.includes("--cleanup");

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [new URL("./index.js", import.meta.url).pathname],
  env: process.env as Record<string, string>,
});
const client = new Client({ name: "astrea-smoke", version: "0.3.0" });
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


// Remove sobras "TESTE MCP" de execuções anteriores (honorários, horas e despesas antes do caso; caso antes do contato).
async function raw(tool: string, args: Record<string, unknown> = {}): Promise<any> {
  const r: any = await client.callTool({ name: tool, arguments: args }).catch((e) => ({ isError: true, content: [{ text: String(e) }] }));
  const t = r?.content?.[0]?.text ?? "";
  if (r?.isError) throw new Error(t.slice(0, 200));
  try { return JSON.parse(t); } catch { return t; }
}
async function sweepLeftovers() {
  let removed = 0;
  const isTest = (x: any) => String(x?.title ?? x?.name ?? x?.description ?? "").startsWith("TESTE MCP");
  for (const status of ["Active", "Inactive"]) {
    const cases = (await raw("astrea_list_cases", { status, limit: 100 }).catch(() => null))?.cases ?? [];
    for (const c of cases.filter(isTest)) {
      const caseId = String(c.id);
      for (const h of (await raw("astrea_list_honoraries", { caseId }).catch(() => null))?.honoraries ?? [])
        await raw("astrea_delete_honorary", { honoraryId: String(h.id) }).then(() => removed++, () => {});
      for (const t of (await raw("astrea_list_timesheets", { caseId }).catch(() => null))?.dtos ?? [])
        await raw("astrea_delete_timesheet", { timesheetId: String(t.id) }).then(() => removed++, () => {});
      for (const e of (await raw("astrea_list_expenses", { caseId }).catch(() => null))?.expenses ?? [])
        await raw("astrea_delete_expense", { expenseId: String(e.id) }).then(() => removed++, () => {});
      await raw("astrea_delete_case", { caseId }).then(() => removed++, (e) => console.log(`  não removi o caso ${caseId}: ${e.message}`));
    }
  }
  for (const c of ((await raw("astrea_list_contacts", { text: "TESTE MCP" }).catch(() => null))?.contacts ?? []).filter(isTest))
    await raw("astrea_delete_contact", { contactId: String(c.id) }).then(() => removed++, (e) => console.log(`  não removi o contato ${c.id}: ${e.message}`));
  for (const t of ((await raw("astrea_list_activity_types").catch(() => null))?.items ?? []).filter(isTest))
    await raw("astrea_delete_activity_type", { activityTypeId: String(t.id) }).then(() => removed++, () => {});
  console.log(`Sobras de testes anteriores removidas: ${removed}\n`);
}

const tools = await client.listTools();
console.log(`Ferramentas expostas: ${tools.tools.length}\n`);
if (!readOnly) await sweepLeftovers();
if (cleanupOnly) {
  await client.close();
  process.exit(0);
}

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
const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
await call("astrea_list_agenda", { from: today, to: today });
await call("astrea_list_tags", {}, (d) => (Array.isArray(d) || Object.values(d ?? {}).some(Array.isArray) ? undefined : "formato inesperado"));
const kanbans = await call("astrea_list_kanbans", {}, (d) => (Array.isArray(d) ? undefined : "não é lista"));
if (kanbans?.[0]?.columns?.[0]) await call("astrea_list_kanban_cards", { kanbanId: String(kanbans[0].id), columnId: String(kanbans[0].columns[0].id) }, (d) => (Array.isArray(d?.activities) ? undefined : "sem activities"));
await call("astrea_list_consultings", {});
const accounts = await call("astrea_list_accounts", {});
const categories = await call("astrea_list_categories", {});
await call("astrea_list_entries", { from: today, to: today }, (d) => (d && "entries" in d ? undefined : "sem entries"));
await call("astrea_list_honoraries", {});
await call("astrea_list_expenses", {});
await call("astrea_list_activity_types", {});
await call("astrea_list_timesheets", {}, (d) => (Array.isArray(d?.dtos) ? undefined : "sem dtos"));
await call("astrea_list_alerts", {});
await call("astrea_list_workflows", {});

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
        // Ferramentas genéricas (apenas leitura aqui)
        await call("astrea_request", { method: "GET", path: `/case/${kase.id}/customers` }, (d) => (d?.[0]?.id ? undefined : "sem clientes"));
        await call("astrea_endpoint", { api: "folders", method: "getCaseById", httpMethod: "GET", query: { id: kase.id, userId: me.id } }, (d) => (String(d?.id) === String(kase.id) ? undefined : "caso diferente"));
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

        // ---------- Prazos, audiências, comentários, etiquetas, kanban ----------
        const kb = kanbans?.[0];
        const deadline = await call("astrea_create_deadline", { name: "TESTE MCP Prazo", dueDate: "2030-01-20", caseId: kase.id }, (d) => (d?.id ? undefined : "sem id"));
        const hearing = await call("astrea_create_hearing", { name: "TESTE MCP Audiência", date: "2030-01-22", start: "09:00", end: "10:00", caseId: kase.id }, (d) => (d?.id ? undefined : "sem id"));
        const task2 = await call("astrea_create_task", { description: "TESTE MCP Tarefa 2", caseId: kase.id }, (d) => (d?.id ? undefined : "sem id"));
        const appt2 = await call("astrea_create_appointment", { description: "TESTE MCP Compromisso 2", date: "2030-01-23", start: "10:00", end: "11:00", caseId: kase.id }, (d) => (d?.id ? undefined : "sem id"));
        const hist2 = await call("astrea_add_history", { caseId: kase.id, text: "TESTE MCP Andamento 2" }, (d) => (d?.id ? undefined : "sem id"));
        if (deadline?.id) {
          await call("astrea_update_deadline", {
            deadlineId: deadline.id, name: "TESTE MCP Prazo (editado)", dueDate: "2030-01-21", caseId: kase.id,
            ...(kb ? { kanbanId: String(kb.id), kanbanColumnId: String(kb.columns[0].id) } : {}),
          });
          await call("astrea_get_deadline", { deadlineId: deadline.id }, (d) => (d?.name?.includes("editado") ? undefined : `nome = ${d?.name}`));
          await call("astrea_set_deadline_status", { deadlineId: deadline.id, status: "DONE" });
          await call("astrea_set_deadline_status", { deadlineId: deadline.id, status: "IN_PROGRESS" });
          if (kb?.columns?.[1]) {
            await call("astrea_list_kanban_cards", { kanbanId: String(kb.id), columnId: String(kb.columns[0].id) },
              (d) => (JSON.stringify(d).includes(deadline.id) ? undefined : "prazo não está no quadro"));
            await call("astrea_move_kanban_card", { kanbanId: String(kb.id), activityId: deadline.id, targetColumnId: String(kb.columns[1].id) });
            await call("astrea_get_deadline", { deadlineId: deadline.id }, (d) => (String(d?.kanbanDetails?.columnId) === String(kb.columns[1].id) ? undefined : "card não mudou de coluna"));
          }
        }
        if (hearing?.id) {
          await call("astrea_update_hearing", { hearingId: hearing.id, name: "TESTE MCP Audiência (editada)", date: "2030-01-22", start: "11:00", end: "12:00", caseId: kase.id });
          await call("astrea_get_hearing", { hearingId: hearing.id }, (d) => (d?.hearingTimeStart === "11:00" ? undefined : `início = ${d?.hearingTimeStart}`));
          await call("astrea_set_hearing_status", { hearingId: hearing.id, status: "DONE" });
        }
        if (appt2?.id) await call("astrea_set_appointment_status", { appointmentId: appt2.id, status: "DONE" });

        // Comentários em cada tipo de item
        const targets: [string, string | undefined][] = [["TASK", task2?.id], ["DEADLINE", deadline?.id], ["HEARING", hearing?.id], ["APPOINTMENT", appt2?.id], ["HISTORICAL", hist2?.id]];
        for (const [origin, originId] of targets) {
          if (!originId) continue;
          await call("astrea_add_comment", { origin, originId, text: "TESTE MCP comentário", caseId: kase.id });
          const list = await call("astrea_list_comments", { origin, originId }, (d) => (JSON.stringify(d).includes("TESTE MCP comentário") ? undefined : "comentário não listado"));
          const mine = (list ?? []).find((c: any) => c.text === "TESTE MCP comentário");
          if (mine) {
            await call("astrea_delete_comment", origin === "TASK" ? { origin, commentId: mine.commenthash, originId } : { origin, commentId: String(mine.id) });
          }
        }

        // Etiquetas
        const tag = await call("astrea_create_tag", { label: "TESTE MCP Etiqueta" }, (d) => (d?.id ? undefined : "sem id"));
        if (tag?.id) {
          const tagId = String(tag.id);
          const tagTargets: [string, string | undefined][] = [["TASK", task2?.id], ["CASE", kase.id], ["DEADLINE", deadline?.id], ["HEARING", hearing?.id], ["APPOINTMENT", appt2?.id], ["HISTORICAL", hist2?.id]];
          for (const [target, id] of tagTargets) {
            if (!id) continue;
            await call("astrea_set_tag", { target, id, tagId, add: true });
            if (target === "DEADLINE") await call("astrea_get_deadline", { deadlineId: id }, (d) => (d?.tagIds?.map(String).includes(tagId) ? undefined : "etiqueta não aplicada"));
            await call("astrea_set_tag", { target, id, tagId, add: false });
          }
          await call("astrea_delete_tag", { tagId });
        }

        // Processo: importante / arquivar
        await call("astrea_toggle_case_important", { caseId: kase.id });
        await call("astrea_toggle_case_important", { caseId: kase.id });
        await call("astrea_toggle_case_active", { caseId: kase.id });
        await call("astrea_toggle_case_active", { caseId: kase.id });

        if (deadline?.id) await call("astrea_delete_deadline", { deadlineId: deadline.id });
        if (hearing?.id) await call("astrea_delete_hearing", { hearingId: hearing.id });
        if (appt2?.id) await call("astrea_delete_appointment", { appointmentId: appt2.id });
        if (task2?.id) await call("astrea_delete_task", { taskId: task2.id });
        if (hist2?.id) await call("astrea_delete_history", { historyId: hist2.id });

        // ---------- Atendimentos ----------
        const cons = await call("astrea_create_consulting", { subject: "TESTE MCP Atendimento", customerId: contact.id, message: "teste" }, (d) => (d?.id ? undefined : "sem id"));
        if (cons?.id) {
          await call("astrea_update_consulting", { consultingId: cons.id, subject: "TESTE MCP Atendimento (editado)" }, (d) => (d?.subject?.includes("editado") ? undefined : "assunto não mudou"));
          await call("astrea_get_consulting", { consultingId: cons.id });
          await call("astrea_add_consulting_note", { consultingId: cons.id, message: "TESTE MCP nota" });
          await call("astrea_list_consulting_notes", { consultingId: cons.id }, (d) => (JSON.stringify(d).includes("TESTE MCP nota") ? undefined : "nota não listada"));
          await call("astrea_set_consulting_active", { consultingId: cons.id, active: false });
          await call("astrea_set_consulting_active", { consultingId: cons.id, active: true });
          await call("astrea_delete_consulting", { consultingId: cons.id });
        }

        // ---------- Financeiro ----------
        const accList = Array.isArray(accounts) ? accounts : accounts?.items ?? accounts?.accounts ?? [];
        const catList = Array.isArray(categories) ? categories : categories?.items ?? [];
        const accountId = accList[0]?.id != null ? String(accList[0].id) : undefined;
        const categoryId = catList.find((c: any) => !c.defaultCategoryFor)?.objectId ?? catList[0]?.objectId;
        if (accountId && categoryId) {
          const entry = await call("astrea_create_entry", { type: "ENTRY_IN", description: "TESTE MCP Lançamento", amount: 12.34, dueDate: "2030-01-15", accountId, categoryId, caseId: kase.id, contactId: contact.id }, (d) => (d?.id ? undefined : "sem id"));
          if (entry?.id) {
            await call("astrea_list_entries", { from: "2030-01-01", to: "2030-01-31" }, (d) => (JSON.stringify(d).includes(entry.id) ? undefined : "lançamento não listado"));
            await call("astrea_toggle_entry_done", { entryId: entry.id, accountId, date: "2030-01-15" }, (d) => (d?.response === "DONE" ? undefined : `status = ${d?.response}`));
            await call("astrea_toggle_entry_done", { entryId: entry.id, accountId });
            await call("astrea_delete_entry", { entryId: entry.id });
          }
        }
        const hon = await call("astrea_create_honorary", { caseId: kase.id, customerId: contact.id, amount: 100, description: "TESTE MCP Honorário", dueDate: "2030-02-10" }, (d) => (d?.id ? undefined : "sem id"));
        if (hon?.id) {
          await call("astrea_get_honorary", { honoraryId: hon.id });
          await call("astrea_delete_honorary", { honoraryId: hon.id });
        }
        const exp = await call("astrea_create_expense", { caseId: kase.id, customerId: contact.id, amount: 7.5, description: "TESTE MCP Despesa", date: "2030-02-11" }, (d) => (d?.id ? undefined : "sem id"));
        if (exp?.id) {
          await call("astrea_get_expense", { expenseId: exp.id });
          await call("astrea_delete_expense", { expenseId: exp.id });
        }
        const atRes = await call("astrea_save_activity_type", { name: "TESTE MCP Atividade", value: 100 }, (d) => (d?.savedActivities?.[0]?.id ? undefined : "sem id"));
        const activityType = atRes?.savedActivities?.find((a: any) => a.name === "TESTE MCP Atividade")?.id;
        if (activityType) {
          const ts = await call("astrea_create_timesheet", { caseId: kase.id, customerId: contact.id, date: today, duration: "01:30", description: "TESTE MCP Timesheet", activityType: String(activityType) }, (d) => (d?.id ? undefined : "sem id"));
          await call("astrea_list_timesheets", { caseId: kase.id }, (d) => (d?.dtos?.length ? undefined : "lançamento não listado"));
          if (ts?.id) await call("astrea_delete_timesheet", { timesheetId: ts.id });
          await call("astrea_delete_activity_type", { activityTypeId: String(activityType) });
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
