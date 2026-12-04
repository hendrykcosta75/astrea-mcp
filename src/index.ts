#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { AstreaClient, AstreaError, redact } from "./client.js";
import { AstreaMore } from "./astrea-more.js";

const client = AstreaClient.fromEnv();
const astrea = new AstreaMore(client);

const server = new McpServer({ name: "astrea", version: "0.3.0" });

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

const id = (what: string) => z.coerce.string().describe(`ID ${what} no Astrea`);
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
    responsibleId: z.coerce.string().optional().describe("ID do usuário responsável (padrão: você)"),
  }, WRITE,
  (a) => astrea.createCase(a));

tool("astrea_update_case", "Editar processo/caso",
  "Altera título, descrição, observações ou responsável de um processo/caso. Campos omitidos não mudam.",
  {
    caseId: id("do processo/caso"),
    title: z.string().optional(),
    description: z.string().optional(),
    observation: z.string().optional(),
    responsibleId: z.coerce.string().optional(),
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
    caseId: z.coerce.string().optional(),
    responsibleId: z.coerce.string().optional(),
    priority: z.number().int().min(0).max(3).optional(),
    taskListId: z.coerce.string().optional(),
  }, WRITE,
  (a) => astrea.createTask(a));

tool("astrea_update_task", "Editar tarefa", "Altera descrição, data, responsável ou prioridade de uma tarefa.",
  {
    taskId: id("da tarefa"),
    description: z.string().optional(),
    dueDate: date.optional(),
    responsibleId: z.coerce.string().optional(),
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
  caseId: z.coerce.string().optional(),
  details: z.string().optional().describe("Observações"),
  address: z.string().optional(),
  responsibleId: z.coerce.string().optional(),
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
    caseId: z.coerce.string().optional(),
  }, READ,
  ({ status, ...o }) => astrea.listClippings(status, o));

// ======================= Agenda por período =======================

const status3 = z.enum(["IN_PROGRESS", "DONE", "CANCELED"]).describe("IN_PROGRESS=pendente, DONE=concluído, CANCELED=cancelado");

tool("astrea_list_agenda", "Agenda por período",
  "Lista tarefas, compromissos, prazos e audiências entre duas datas (todos os tipos por padrão).",
  {
    from: date, to: date,
    tasks: z.boolean().optional(), appointments: z.boolean().optional(),
    deadlines: z.boolean().optional(), hearings: z.boolean().optional(),
    status: z.enum(["ALL", "IN_PROGRESS", "DONE"]).optional(),
  }, READ,
  (a) => astrea.listAgenda(a));

tool("astrea_set_appointment_status", "Status do compromisso",
  "Marca um compromisso como concluído, cancelado ou pendente.",
  { appointmentId: id("do compromisso"), status: status3, reason: z.string().optional() }, WRITE,
  ({ appointmentId, status, reason }) => astrea.setAppointmentStatus(appointmentId, status, reason));

// ======================= Prazos =======================

tool("astrea_get_deadline", "Detalhe do prazo", "Detalhes de um prazo.",
  { deadlineId: id("do prazo") }, READ, ({ deadlineId }) => astrea.getDeadline(deadlineId));

tool("astrea_create_deadline", "Criar prazo", "Cria um prazo (dia inteiro), opcionalmente vinculado a um processo/caso.",
  { name: z.string().min(1), dueDate: date, caseId: z.coerce.string().optional(), responsibleId: z.coerce.string().optional(), comments: z.string().optional(), kanbanId: z.coerce.string().optional().describe("Quadro (astrea_list_kanbans), para pôr no Kanban"), kanbanColumnId: z.coerce.string().optional() }, WRITE,
  (a) => astrea.saveDeadline(a));

tool("astrea_update_deadline", "Editar prazo", "Regrava um prazo com os dados informados.",
  { deadlineId: id("do prazo"), name: z.string().min(1), dueDate: date, caseId: z.coerce.string().optional(), responsibleId: z.coerce.string().optional(), comments: z.string().optional(), kanbanId: z.coerce.string().optional().describe("Quadro (astrea_list_kanbans), para pôr no Kanban"), kanbanColumnId: z.coerce.string().optional() }, WRITE,
  ({ deadlineId, ...a }) => astrea.saveDeadline({ ...a, id: deadlineId }));

tool("astrea_set_deadline_status", "Status do prazo", "Conclui, cancela (exige motivo) ou reabre um prazo.",
  { deadlineId: id("do prazo"), status: status3, reason: z.string().optional() }, WRITE,
  ({ deadlineId, status, reason }) => astrea.setDeadlineStatus(deadlineId, status, reason));

tool("astrea_delete_deadline", "Excluir prazo", "Exclui um prazo. AÇÃO DESTRUTIVA: confirme antes.",
  { deadlineId: id("do prazo") }, DELETE, ({ deadlineId }) => astrea.deleteDeadline(deadlineId));

// ======================= Audiências =======================

const hearingShape = {
  name: z.string().min(1), date, start: time, end: time.optional(), caseId: z.coerce.string().optional(),
  responsibleId: z.coerce.string().optional(), address: z.string().optional(), courthouse: z.string().optional().describe("Fórum/vara"),
  courthouseRoom: z.string().optional().describe("Sala"), comments: z.string().optional(),
  kanbanId: z.coerce.string().optional().describe("Quadro (astrea_list_kanbans), para pôr no Kanban"), kanbanColumnId: z.coerce.string().optional(),
};

tool("astrea_get_hearing", "Detalhe da audiência", "Detalhes de uma audiência.",
  { hearingId: id("da audiência") }, READ, ({ hearingId }) => astrea.getHearing(hearingId));

tool("astrea_create_hearing", "Criar audiência", "Cria uma audiência, opcionalmente vinculada a um processo/caso.",
  hearingShape, WRITE, (a) => astrea.saveHearing(a));

tool("astrea_update_hearing", "Editar audiência", "Regrava uma audiência com os dados informados.",
  { hearingId: id("da audiência"), ...hearingShape }, WRITE,
  ({ hearingId, ...a }) => astrea.saveHearing({ ...a, id: hearingId }));

tool("astrea_set_hearing_status", "Status da audiência", "Conclui, cancela (exige motivo) ou reabre uma audiência.",
  { hearingId: id("da audiência"), status: status3, reason: z.string().optional() }, WRITE,
  ({ hearingId, status, reason }) => astrea.setHearingStatus(hearingId, status, reason));

tool("astrea_delete_hearing", "Excluir audiência", "Exclui uma audiência. AÇÃO DESTRUTIVA: confirme antes.",
  { hearingId: id("da audiência") }, DELETE, ({ hearingId }) => astrea.deleteHearing(hearingId));

// ======================= Comentários =======================

const origin = z.enum(["TASK", "DEADLINE", "HEARING", "APPOINTMENT", "HISTORICAL"])
  .describe("Tipo do item: TASK=tarefa, DEADLINE=prazo, HEARING=audiência, APPOINTMENT=compromisso, HISTORICAL=andamento");

tool("astrea_list_comments", "Comentários", "Lista comentários de uma tarefa, prazo, audiência, compromisso ou andamento.",
  { origin, originId: z.coerce.string() }, READ, ({ origin, originId }) => astrea.listComments(origin, originId));

tool("astrea_add_comment", "Comentar", "Adiciona um comentário a uma tarefa, prazo, audiência, compromisso ou andamento.",
  { origin, originId: z.coerce.string(), text: z.string().min(1), caseId: z.coerce.string().optional() }, WRITE,
  ({ origin, originId, text, caseId }) => astrea.addComment(origin, originId, text, caseId));

tool("astrea_delete_comment", "Excluir comentário",
  "Exclui um comentário. Para tarefas, informe também originId (taskId). AÇÃO DESTRUTIVA.",
  { origin, commentId: z.coerce.string(), originId: z.coerce.string().optional() }, DELETE,
  ({ origin, commentId, originId }) => astrea.deleteComment(origin, commentId, originId));

// ======================= Etiquetas =======================

tool("astrea_list_tags", "Etiquetas", "Lista as etiquetas do escritório.", {}, READ, () => astrea.listTags());

tool("astrea_create_tag", "Criar etiqueta", "Cria uma etiqueta.",
  { label: z.string().min(1), color: z.string().optional().describe("Cor hex, ex.: #1E88E5") }, WRITE,
  (a) => astrea.saveTag(a));

tool("astrea_delete_tag", "Excluir etiqueta", "Exclui uma etiqueta. AÇÃO DESTRUTIVA.",
  { tagId: id("da etiqueta") }, DELETE, ({ tagId }) => astrea.deleteTag(tagId));

tool("astrea_set_tag", "Aplicar/remover etiqueta",
  "Aplica (add=true) ou remove (add=false) uma etiqueta de uma tarefa, processo/caso, prazo, audiência, compromisso, publicação ou andamento.",
  {
    target: z.enum(["TASK", "CASE", "DEADLINE", "HEARING", "APPOINTMENT", "CLIPPING", "HISTORICAL"]),
    id: z.coerce.string().describe("ID do item"), tagId: z.coerce.string(), add: z.boolean().default(true),
  }, WRITE,
  ({ target, id, tagId, add }) => astrea.setTag(target, id, tagId, add));

// ======================= Publicações (ações) =======================

tool("astrea_get_clipping", "Detalhe da publicação", "Retorna uma publicação.",
  { clippingId: id("da publicação") }, READ, ({ clippingId }) => astrea.getClipping(clippingId));

tool("astrea_clipping_action", "Descartar/reabrir publicação",
  "discard = descartar, reset = voltar para recebidas, block = bloquear termo.",
  { clippingId: id("da publicação"), action: z.enum(["discard", "reset", "block"]) }, WRITE,
  ({ clippingId, action }) => astrea.clippingAction(clippingId, action));

tool("astrea_assign_clipping", "Tratar publicação",
  "Vincula a publicação a um processo/caso, gravando-a como andamento.",
  { clippingId: id("da publicação"), caseId: id("do processo/caso") }, WRITE,
  ({ clippingId, caseId }) => astrea.assignClipping(clippingId, caseId));

// ======================= Kanban =======================

tool("astrea_list_kanbans", "Quadros Kanban", "Lista os quadros Kanban e suas colunas.", {}, READ, () => astrea.listKanbans());

tool("astrea_list_kanban_cards", "Cards da coluna", "Lista os cards (atividades) de uma coluna de um quadro Kanban. Sem from/to, usa de 1 ano atrás até 5 anos à frente.",
  { kanbanId: z.coerce.string(), columnId: z.coerce.string(), from: date.optional(), to: date.optional(), limit: z.number().int().optional() }, READ,
  ({ kanbanId, columnId, ...o }) => astrea.listKanbanCards(kanbanId, columnId, o));

tool("astrea_move_kanban_card", "Mover card", "Move uma atividade (prazo, audiência etc., pelo id da atividade) para outra coluna do quadro.",
  { kanbanId: z.coerce.string(), activityId: z.coerce.string(), targetColumnId: z.coerce.string() }, WRITE,
  ({ kanbanId, activityId, targetColumnId }) => astrea.moveKanbanCard(kanbanId, activityId, targetColumnId));

// ======================= Atendimentos =======================

tool("astrea_list_consultings", "Atendimentos", "Lista atendimentos (consultas) do escritório.",
  { status: z.enum(["Active", "Inactive", ""]).default("Active"), subject: z.string().optional(), customerId: z.coerce.string().optional(), limit: z.number().int().optional(), cursor: z.string().optional() }, READ,
  (a) => astrea.listConsultings(a));

tool("astrea_get_consulting", "Detalhe do atendimento", "Detalhes de um atendimento.",
  { consultingId: id("do atendimento") }, READ, ({ consultingId }) => astrea.getConsulting(consultingId));

tool("astrea_create_consulting", "Criar atendimento", "Cria um atendimento para um cliente.",
  { subject: z.string().min(1), customerId: id("do contato cliente"), message: z.string().optional(), caseId: z.coerce.string().optional(), responsibleId: z.coerce.string().optional() }, WRITE,
  (a) => astrea.createConsulting(a));

tool("astrea_update_consulting", "Editar atendimento", "Altera assunto ou responsável de um atendimento.",
  { consultingId: id("do atendimento"), subject: z.string().optional(), responsibleId: z.coerce.string().optional() }, WRITE,
  ({ consultingId, ...c }) => astrea.updateConsulting(consultingId, c));

tool("astrea_set_consulting_active", "Ativar/inativar atendimento", "Ativa ou inativa (encerra) um atendimento.",
  { consultingId: id("do atendimento"), active: z.boolean() }, WRITE,
  ({ consultingId, active }) => astrea.setConsultingActive(consultingId, active));

tool("astrea_delete_consulting", "Excluir atendimento", "Exclui um atendimento. AÇÃO DESTRUTIVA.",
  { consultingId: id("do atendimento") }, DELETE, ({ consultingId }) => astrea.deleteConsulting(consultingId));

tool("astrea_add_consulting_note", "Anotar no atendimento", "Adiciona uma anotação a um atendimento.",
  { consultingId: id("do atendimento"), message: z.string().min(1) }, WRITE,
  ({ consultingId, message }) => astrea.addConsultingNote(consultingId, message));

tool("astrea_list_consulting_notes", "Anotações do atendimento", "Lista as anotações de um atendimento.",
  { consultingId: id("do atendimento") }, READ, ({ consultingId }) => astrea.listConsultingNotes(consultingId));

// ======================= Processos: arquivar / importante =======================

tool("astrea_toggle_case_active", "Arquivar/reativar processo", "Alterna o processo/caso entre ativo e arquivado (inativo).",
  { caseId: id("do processo/caso") }, WRITE, ({ caseId }) => astrea.setCaseActive(caseId));

tool("astrea_toggle_case_important", "Marcar processo como importante", "Alterna a marcação de importante do processo/caso.",
  { caseId: id("do processo/caso") }, WRITE, ({ caseId }) => astrea.toggleCaseImportant(caseId));

// ======================= Financeiro =======================

tool("astrea_list_accounts", "Contas financeiras", "Lista as contas financeiras ativas.", {}, READ, () => astrea.listAccounts());
tool("astrea_list_categories", "Categorias financeiras", "Lista as categorias de lançamento.", {}, READ, () => astrea.listCategories());

tool("astrea_list_entries", "Lançamentos financeiros", "Lista lançamentos (receitas/despesas do escritório) no período.",
  {
    from: date, to: date, type: z.enum(["ENTRY_IN", "ENTRY_OUT", "BOTH"]).optional(),
    status: z.enum(["ALL", "OPEN", "DONE"]).optional(), caseId: z.coerce.string().optional(), contactId: z.coerce.string().optional(),
    accountId: z.coerce.string().optional().describe("Padrão: todas as contas ativas"),
  }, READ,
  (a) => astrea.listEntries(a));

tool("astrea_create_entry", "Criar lançamento", "Cria um lançamento financeiro (ENTRY_IN = receita, exige contactId do cliente; ENTRY_OUT = despesa).",
  {
    type: z.enum(["ENTRY_IN", "ENTRY_OUT"]), description: z.string().min(1), amount: z.number().positive(), dueDate: date,
    accountId: z.coerce.string().describe("De astrea_list_accounts"), categoryId: z.coerce.string().describe("objectId de astrea_list_categories"),
    caseId: z.coerce.string().optional(), contactId: z.coerce.string().optional(), done: z.boolean().optional().describe("Já pago/recebido"),
  }, WRITE,
  (a) => astrea.saveEntry(a));

tool("astrea_toggle_entry_done", "Baixar/reabrir lançamento", "Alterna um lançamento entre pago/recebido e em aberto.",
  { entryId: z.coerce.string(), accountId: z.coerce.string(), date: date.optional() }, WRITE,
  ({ entryId, accountId, date }) => astrea.toggleEntryDone(entryId, accountId, date));

tool("astrea_delete_entry", "Excluir lançamento", "Exclui um lançamento financeiro. AÇÃO DESTRUTIVA.",
  { entryId: z.coerce.string(), reason: z.string().optional() }, DELETE,
  ({ entryId, reason }) => astrea.deleteEntry(entryId, reason));

tool("astrea_list_honoraries", "Honorários", "Lista honorários (opcionalmente de um processo/caso).",
  { caseId: z.coerce.string().optional() }, READ, ({ caseId }) => astrea.listHonoraries(caseId));

tool("astrea_create_honorary", "Lançar honorário", "Lança um honorário em um processo/caso.",
  { caseId: z.coerce.string(), customerId: z.coerce.string(), amount: z.number().positive(), description: z.string().min(1), dueDate: date }, WRITE,
  (a) => astrea.createHonorary(a));

tool("astrea_get_honorary", "Detalhe do honorário", "Detalhes de um honorário.",
  { honoraryId: z.coerce.string() }, READ, ({ honoraryId }) => astrea.getHonorary(honoraryId));

tool("astrea_delete_honorary", "Excluir honorário", "Exclui um honorário. AÇÃO DESTRUTIVA.",
  { honoraryId: z.coerce.string() }, DELETE, ({ honoraryId }) => astrea.deleteHonorary(honoraryId));

tool("astrea_list_expenses", "Despesas de processos", "Lista despesas (opcionalmente de um processo/caso).",
  { caseId: z.coerce.string().optional() }, READ, ({ caseId }) => astrea.listExpenses(caseId));

tool("astrea_create_expense", "Lançar despesa", "Lança uma despesa em um processo/caso.",
  { caseId: z.coerce.string(), customerId: z.coerce.string(), amount: z.number().positive(), description: z.string().min(1), date }, WRITE,
  (a) => astrea.createExpense(a));

tool("astrea_get_expense", "Detalhe da despesa", "Detalhes de uma despesa.",
  { expenseId: z.coerce.string() }, READ, ({ expenseId }) => astrea.getExpense(expenseId));

tool("astrea_delete_expense", "Excluir despesa", "Exclui uma despesa. AÇÃO DESTRUTIVA.",
  { expenseId: z.coerce.string() }, DELETE, ({ expenseId }) => astrea.deleteExpense(expenseId));

tool("astrea_list_activity_types", "Tipos de atividade (timesheet)", "Tipos de atividade para lançamentos de horas.", {}, READ,
  () => astrea.listActivityTypes());

tool("astrea_save_activity_type", "Criar/editar tipo de atividade", "Cria (ou edita, com activityTypeId) um tipo de atividade do timesheet, com valor por hora.",
  { activityTypeId: z.coerce.string().optional(), name: z.string().min(1), description: z.string().optional(), value: z.number().nonnegative().describe("Valor da hora (R$)") }, WRITE,
  ({ activityTypeId, ...a }) => astrea.saveActivityType({ ...a, id: activityTypeId }));

tool("astrea_delete_activity_type", "Excluir tipo de atividade", "Exclui um tipo de atividade do timesheet. AÇÃO DESTRUTIVA.",
  { activityTypeId: z.coerce.string() }, DELETE, ({ activityTypeId }) => astrea.deleteActivityType(activityTypeId));

tool("astrea_list_timesheets", "Timesheet", "Lista lançamentos de horas (opcionalmente de um processo/caso).",
  { caseId: z.coerce.string().optional() }, READ, ({ caseId }) => astrea.listTimesheets(caseId));

tool("astrea_create_timesheet", "Lançar horas", "Lança horas trabalhadas em um processo/caso.",
  { caseId: z.coerce.string(), customerId: z.coerce.string(), date: date.describe("Não pode ser data futura"), duration: time.describe("Duração HH:MM"), description: z.string().min(1), activityType: z.string().describe("id de astrea_list_activity_types") }, WRITE,
  (a) => astrea.createTimesheet(a));

tool("astrea_delete_timesheet", "Excluir lançamento de horas", "Exclui um lançamento de horas. AÇÃO DESTRUTIVA.",
  { timesheetId: z.coerce.string() }, DELETE, ({ timesheetId }) => astrea.deleteTimesheet(timesheetId));

// ======================= Alertas e workflows =======================

tool("astrea_list_alerts", "Alertas", "Lista alertas do usuário até a data informada (padrão: hoje).",
  { toDate: date.optional() }, READ, ({ toDate }) => astrea.listAlerts(toDate));

tool("astrea_dismiss_alert", "Descartar alerta", "Descarta um alerta.",
  { alertId: z.coerce.string() }, WRITE, ({ alertId }) => astrea.dismissAlert(alertId));

tool("astrea_list_workflows", "Workflows", "Lista os modelos de workflow (atividades predefinidas).", {}, READ,
  () => astrea.listWorkflows());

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
