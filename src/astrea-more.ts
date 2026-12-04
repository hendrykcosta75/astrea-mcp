/**
 * Módulos adicionais: agenda, prazos, audiências, comentários, etiquetas, publicações,
 * kanban, atendimentos, financeiro (lançamentos, honorários, despesas, timesheet),
 * alertas e workflows.
 */
import { Astrea, Obj, enc, nowBrasilia, toIso } from "./astrea.js";

export type CommentOrigin = "TASK" | "DEADLINE" | "HEARING" | "APPOINTMENT" | "HISTORICAL";
export type TagTarget = "TASK" | "CASE" | "DEADLINE" | "HEARING" | "APPOINTMENT" | "CLIPPING" | "HISTORICAL";
export type ActivityStatus = "IN_PROGRESS" | "DONE" | "CANCELED";

const ymd = (d: string) => d.replace(/-/g, "");
const kanban = (i: { kanbanId?: string; kanbanColumnId?: string }) =>
  i.kanbanId && i.kanbanColumnId ? { id: i.kanbanId, columnId: i.kanbanColumnId } : null;

export class AstreaMore extends Astrea {
  // ---------------- Agenda por período ----------------

  async listAgenda(input: {
    from: string; to: string;
    tasks?: boolean; appointments?: boolean; deadlines?: boolean; hearings?: boolean;
    status?: "ALL" | "IN_PROGRESS" | "DONE";
  }) {
    const uid = await this.uid();
    const sel = (v?: boolean) => v ?? true;
    return this.client.request("POST", "/calendar-pro/complete", {
      from: ymd(input.from),
      to: ymd(input.to),
      userId: uid,
      cursors: { deadlineCursor: "", eventCursor: "", hearingCursor: "", taskCursor: "" },
      query: {
        date: toIso(input.from, "12:00"),
        start: toIso(input.from, "00:00"),
        end: new Date(new Date(toIso(input.to, "23:59")).getTime() + 59_999).toISOString(),
        dateFilterPeriod: "MANUAL",
        userId: uid,
        taskSelected: sel(input.tasks),
        appointmentSelected: sel(input.appointments),
        hearingSelected: sel(input.hearings),
        deadlineSelected: sel(input.deadlines),
        status: input.status ?? "ALL",
        tags: [],
        userFilter: { type: "CF_RESPONSIBLE", selected: [], users: [] },
        customers: [], cases: [], tagIds: [],
      },
    });
  }

  async setAppointmentStatus(appointmentId: string, status: ActivityStatus, reason = "") {
    return this.client.request("PUT", "/appointments/status", {
      appointmentId, status, reason, userId: await this.uid(),
    });
  }

  // ---------------- Prazos ----------------

  async getDeadline(id: string) {
    return this.client.request("GET", `/deadlines/${enc(id)}`);
  }

  async saveDeadline(input: {
    id?: string; name: string; dueDate: string; caseId?: string; responsibleId?: string;
    comments?: string; status?: ActivityStatus; kanbanId?: string; kanbanColumnId?: string;
  }) {
    const uid = await this.uid();
    const body: Obj = {
      name: input.name,
      dueDate: input.dueDate,
      responsibleId: input.responsibleId ?? uid,
      userId: uid,
      ownerId: uid,
      status: input.status ?? "IN_PROGRESS",
      allDay: true,
      caseId: input.caseId ?? null,
      rootCaseId: null,
      deadlineDays: "workingDays",
      quantity: null,
      tagIds: [],
      comments: input.comments ?? "",
      alertNumTimeUnit: "",
      alertTimeUnit: "TUE_DAYS",
      notify: false,
      parentId: null,
      parentType: null,
      kanbanDetails: kanban(input),
    };
    if (input.id) body.deadlineId = input.id;
    const res: Obj = await this.client.request("POST", "/deadlines/save", body);
    return { id: String(res?.response ?? res?.id ?? input.id ?? "") || undefined, raw: res };
  }

  async setDeadlineStatus(id: string, status: ActivityStatus, reason = "") {
    return this.client.request("POST", "/deadlines/update-status", {
      deadlineId: id, status, reason, userId: await this.uid(),
    });
  }

  async deleteDeadline(id: string) {
    await this.client.request("POST", `/deadlines/${enc(id)}/delete`, {});
    return { deleted: id };
  }

  // ---------------- Audiências ----------------

  async getHearing(id: string) {
    return this.client.request("GET", `/hearings/${enc(id)}`);
  }

  async saveHearing(input: {
    id?: string; name: string; date: string; start: string; end?: string; caseId?: string;
    responsibleId?: string; address?: string; courthouse?: string; courthouseRoom?: string;
    comments?: string; status?: ActivityStatus; kanbanId?: string; kanbanColumnId?: string;
  }) {
    const uid = await this.uid();
    const body: Obj = {
      name: input.name,
      hearingDateStart: input.date,
      hearingDateEnd: input.date,
      hearingTimeStart: input.start,
      hearingTimeEnd: input.end ?? input.start,
      caseId: input.caseId ?? null,
      rootCaseId: null,
      responsibleId: input.responsibleId ?? uid,
      userId: uid,
      ownerId: uid,
      status: input.status ?? "IN_PROGRESS",
      address: input.address ?? "",
      courthouse: input.courthouse ?? "",
      courthouseRoom: input.courthouseRoom ?? "",
      comments: input.comments ?? "",
      tagIds: [],
      reminders: [],
      notify: false,
      kanbanDetails: kanban(input),
    };
    if (input.id) body.hearingId = input.id;
    const res: Obj = await this.client.request("POST", "/hearings/save", body);
    return { id: String(res?.response ?? res?.id ?? res?.hearingId ?? input.id ?? "") || undefined, raw: res };
  }

  async setHearingStatus(id: string, status: ActivityStatus, reason = "") {
    return this.client.request("POST", "/hearings/update-status", {
      hearingId: id, status, reason, userId: await this.uid(),
    });
  }

  async deleteHearing(id: string) {
    await this.client.request("POST", `/hearings/${enc(id)}/delete`, {});
    return { deleted: id };
  }

  // ---------------- Comentários ----------------

  async listComments(origin: CommentOrigin, originId: string) {
    if (origin === "TASK") {
      return this.client.request("GET", `/tasks/${enc(originId)}/comments`, undefined, {
        query: { showAll: true, hideAutomatic: false },
      });
    }
    return this.client.request("GET", `/comments/origin/${origin}/originId/${enc(originId)}`);
  }

  async addComment(origin: CommentOrigin, originId: string, text: string, caseId?: string) {
    const uid = await this.uid();
    if (origin === "TASK") {
      return this.client.endpoint("workspace", "saveComment", {
        taskId: originId, userId: uid, text, type: 0, when: new Date().toISOString(),
        mentions: [], attachments: [], driveFiles: [],
      });
    }
    const body: Obj = { author: uid, origin, originId, text, mentions: [], attachments: [], driveFiles: [] };
    if (caseId) body.case = caseId;
    return this.client.request("POST", "/comments", body);
  }

  async deleteComment(origin: CommentOrigin, commentId: string, originId?: string) {
    const uid = await this.uid();
    if (origin === "TASK") {
      if (!originId) throw new Error("Para comentário de tarefa, informe o taskId (originId).");
      await this.client.endpoint("workspace", "removeComment", undefined, "POST", {
        commenthash: commentId, taskId: originId, userId: uid,
      });
    } else {
      await this.client.request("DELETE", `/comments/${enc(commentId)}/user/${uid}`);
    }
    return { deleted: commentId };
  }

  // ---------------- Etiquetas ----------------

  async listTags() {
    return this.client.request("GET", "/tags/get-all-tags");
  }

  async saveTag(input: { id?: string; label: string; color?: string; restrictions?: string[] }) {
    return this.client.request("POST", "/tags/save-tag", {
      ...(input.id ? { id: input.id } : {}),
      label: input.label,
      color: input.color ?? "#1E88E5",
      restrictions: input.restrictions ?? [],
      active: true,
    }, { query: { userId: await this.uid() } });
  }

  async deleteTag(tagId: string) {
    await this.client.request("DELETE", "/tags/delete-tag", undefined, { query: { tagId } });
    return { deleted: tagId };
  }

  async setTag(target: TagTarget, id: string, tagId: string, add: boolean) {
    const uid = await this.uid();
    switch (target) {
      case "TASK":
        return add
          ? this.client.endpoint("workspace", "addTagToTask", undefined, "GET", { taskId: id, tagId, loggedUserId: uid })
          : this.client.endpoint("workspace", "removeTagFromTask", undefined, "GET", { taskId: id, tagId, userId: uid });
      case "CASE":
        return this.client.endpoint("folders", add ? "addTagToCase" : "removeTagFromCase", undefined, "GET", { caseId: id, tagId, userId: uid });
      case "DEADLINE":
        return this.client.request(add ? "POST" : "DELETE", `/deadlines/${enc(id)}/tag/${enc(tagId)}`);
      case "HEARING":
        return this.client.request(add ? "POST" : "DELETE", `/hearings/${enc(id)}/tag/${enc(tagId)}`);
      case "APPOINTMENT":
        return this.client.request(add ? "POST" : "DELETE", `/appointments/${enc(id)}/tag/${enc(tagId)}`);
      case "CLIPPING":
        return this.client.request("POST", `/clippings/${enc(id)}/toggle-tag/${enc(tagId)}/${add}`);
      case "HISTORICAL":
        return this.client.request(add ? "PUT" : "DELETE", `/historical/${enc(id)}/user/${uid}/tag/${enc(tagId)}`);
    }
  }

  // ---------------- Publicações ----------------

  async getClipping(id: string) {
    return this.client.request("GET", `/clippings/${enc(id)}`);
  }

  async clippingAction(id: string, action: "discard" | "reset" | "block") {
    await this.client.request("POST", `/clippings/${enc(id)}/${action}/user/${await this.uid()}`);
    return { id, action };
  }

  /** Trata a publicação: grava como andamento do processo/caso informado. */
  async assignClipping(id: string, caseId: string) {
    return this.client.request("POST", "/clippings/assign", { userId: await this.uid(), clippingId: id, caseId });
  }

  // ---------------- Kanban ----------------

  async listKanbans() {
    return this.client.request("GET", "/kanbans");
  }

  async listKanbanCards(kanbanId: string, columnId: string, opts: { from?: string; to?: string; limit?: number; cursor?: string } = {}) {
    // Sem from/to a API devolve lista vazia: padrão = 1 ano para trás até 5 anos à frente.
    const y = Number(nowBrasilia().date.slice(0, 4));
    const body: Obj = {
      columnId, limit: opts.limit ?? 50,
      from: Number(ymd(opts.from ?? `${y - 1}-01-01`)), to: Number(ymd(opts.to ?? `${y + 5}-12-31`)),
    };
    if (opts.cursor) body.cursor = opts.cursor;
    return this.client.request("POST", `/kanbans/${enc(kanbanId)}/activities/query/by-column`, body);
  }

  async moveKanbanCard(kanbanId: string, activityId: string, targetColumnId: string) {
    return this.client.request("PUT", `/kanbans/${enc(kanbanId)}/activities/${enc(activityId)}/move`, { targetColumnId });
  }

  // ---------------- Atendimentos ----------------

  async listConsultings(opts: { status?: "Active" | "Inactive" | ""; subject?: string; customerId?: string; limit?: number; cursor?: string } = {}) {
    return this.client.request("POST", "/consulting/query", {
      status: opts.status ?? "Active", tagIds: [], subject: opts.subject ?? "", consultingId: null,
      customerId: opts.customerId ?? null, caseAttached: null, order: "-createDate", limit: opts.limit ?? 30,
      createdAt: null, dateBegin: null, dateEnd: null, cursor: opts.cursor ?? "",
    });
  }

  async getConsulting(id: string) {
    return this.client.request("GET", `/consulting/${enc(id)}`);
  }

  async createConsulting(input: { subject: string; message?: string; customerId: string; caseId?: string; responsibleId?: string }) {
    const uid = await this.uid();
    const res: Obj = await this.client.request("POST", "/consulting", {
      subject: input.subject,
      message: input.message ?? "",
      tagIds: [],
      responsibleId: input.responsibleId ?? uid,
      ownerId: uid,
      active: true,
      customers: [{ id: input.customerId, main: true }],
      caseAttached: input.caseId ? { id: input.caseId } : null,
      messages: input.message ? [{ message: input.message, userAuthor: uid }] : [],
    });
    return { id: res?.id != null ? String(res.id) : undefined, raw: res };
  }

  async updateConsulting(id: string, changes: { subject?: string; responsibleId?: string }) {
    // Mesmo corpo que a tela de edição envia (PUT /consulting/:id com updateAuthor).
    const cur = (await this.getConsulting(id)) as Obj;
    const body: Obj = {
      id: cur.id, subject: cur.subject, tagIds: cur.tagIds ?? [], responsibleId: cur.responsibleId,
      ownerId: cur.ownerId, active: cur.active, customers: cur.customers ?? [],
      caseAttached: (cur.caseAttached as Obj)?.id ? cur.caseAttached : null,
      updateAuthor: await this.uid(), createdDate: cur.createdDate != null ? String(cur.createdDate) : undefined,
    };
    for (const [k, v] of Object.entries(changes)) if (v !== undefined) body[k] = v;
    await this.client.request("PUT", `/consulting/${enc(id)}`, body);
    return this.getConsulting(id);
  }

  async setConsultingActive(id: string, active: boolean) {
    await this.client.request("PUT", `/consulting/${enc(id)}/${active ? "activate" : "inactivate"}`, { userAuthor: await this.uid() });
    return { id, active };
  }

  async deleteConsulting(id: string) {
    await this.client.request("DELETE", `/consulting/${enc(id)}/user/${await this.uid()}`);
    return { deleted: id };
  }

  async addConsultingNote(consultingId: string, message: string) {
    return this.client.request("POST", "/consulting-message", {
      consultingId, userAuthor: await this.uid(), message,
    });
  }

  async listConsultingNotes(consultingId: string, limit = 30) {
    return this.client.request("POST", "/consulting-message/query", { cursor: "", limit, consulting: { id: consultingId } });
  }

  // ---------------- Processos: arquivar / importante ----------------

  async setCaseActive(caseId: string) {
    return this.client.request("PUT", "/case/toggle-activate-inactivate-case", {
      caseId, unlink: false, isFromMainCase: true, userId: await this.uid(),
    });
  }

  async toggleCaseImportant(caseId: string) {
    return this.client.request("POST", `/case/${enc(caseId)}/toggle-important/user/${await this.uid()}`);
  }

  // ---------------- Financeiro ----------------

  async listAccounts() {
    return this.client.request("GET", "/accounts/active");
  }

  async listCategories() {
    return this.client.endpoint("financial", "getAllAllowedCategories", undefined, "GET");
  }

  async listEntries(input: { from: string; to: string; type?: "ENTRY_IN" | "ENTRY_OUT" | "BOTH"; status?: string; caseId?: string; contactId?: string; accountId?: string }) {
    // Mesmo formato do EntryQuery da UI: meses começam em 0 (Date.getMonth()).
    const [yb, mb, db] = input.from.split("-").map(Number);
    const [ye, me, de] = input.to.split("-").map(Number);
    let accIds: unknown[] = input.accountId ? [input.accountId] : [];
    if (!accIds.length) {
      const accs = (await this.listAccounts().catch(() => [])) as any;
      const list = Array.isArray(accs) ? accs : accs?.items ?? accs?.accounts ?? [];
      accIds = list.map((a: any) => a.id).filter(Boolean);
    }
    return this.client.endpoint("financial", "getEntries", {
      yearBegin: yb, monthBegin: mb - 1, dayBegin: db, yearEnd: ye, monthEnd: me - 1, dayEnd: de,
      periodTypeFilter: "DUE_DATE", type: input.type ?? "BOTH", status: input.status ?? "ALL",
      caseIds: input.caseId ? [input.caseId] : [], contactIds: input.contactId ? [input.contactId] : [],
      categoryIds: [], accIds, overdue: false, showTransfers: true, onlyTransfers: false, onlyBankSlip: false,
    });
  }

  async saveEntry(input: {
    id?: string; type: "ENTRY_IN" | "ENTRY_OUT"; description: string; amount: number; dueDate: string;
    accountId: string; categoryId: string; caseId?: string; contactId?: string; done?: boolean;
  }) {
    const uid = await this.uid();
    const body: Obj = {
      entryType: input.type,
      description: input.description,
      amount: input.amount,
      dueDate: input.dueDate,
      status: input.done ? "DONE" : "OPEN",
      account: input.accountId,
      category: input.categoryId,
      caseId: input.caseId ?? null,
      responsibleId: uid,
      userId: uid,
      subType: "DETACHED",
      entryRecurrence: 1,
    };
    if (input.done) body.paymentDate = input.dueDate;
    if (input.type === "ENTRY_IN" && !input.contactId) throw new Error("Receita (ENTRY_IN) exige contactId (cliente).");
    if (input.contactId) {
      body[input.type === "ENTRY_IN" ? "receivedFromId" : "payToId"] = input.contactId;
      if (input.type === "ENTRY_IN") body.customerId = input.contactId;
    }
    if (input.id) body.id = input.id;
    return this.client.endpoint("financial", "saveEntry", body);
  }

  async toggleEntryDone(entryId: string, accountId: string, date?: string) {
    return this.client.endpoint("financial", "toggleDoneOpenEntry", undefined, "GET", {
      entryId, accountId, date: date ?? nowBrasilia().date, userId: await this.uid(), applyRoolback: false,
    });
  }

  async deleteEntry(entryId: string, reason = "") {
    await this.client.endpoint("financial", "deleteEntry", undefined, "POST", { entryId, userId: await this.uid(), reason });
    return { deleted: entryId };
  }

  // Honorários
  async listHonoraries(caseId?: string) {
    return this.client.request("POST", "/honoraries/query", { caseId: caseId ?? null, limit: 50, cursor: "" });
  }

  async createHonorary(input: { caseId: string; customerId: string; amount: number; description: string; dueDate: string }) {
    const uid = await this.uid();
    await this.client.request("POST", "/honoraries/list", {
      responsibleId: uid, owner: uid, caseId: input.caseId, customerId: input.customerId, country: "BRAZIL",
      honoraries: [{
        amount: input.amount, netValue: input.amount, description: input.description, dueDate: toIso(input.dueDate, "12:00"),
        honoraryRecurrence: 1, payment: 3, status: 0, type: 1, alertWhenCloseCase: false,
      }],
    });
    // A API responde 204 sem corpo: devolve o registro criado buscando no processo.
    const list = (await this.listHonoraries(input.caseId)) as Obj;
    const found = ((list.honoraries as Obj[]) ?? []).find((h) => h.description === input.description);
    return found ? { id: String(found.id), ...found } : { created: true };
  }

  async getHonorary(id: string) {
    return this.client.request("GET", `/honoraries/${enc(id)}`);
  }

  async deleteHonorary(id: string) {
    await this.client.request("DELETE", `/honoraries/${enc(id)}`);
    return { deleted: id };
  }

  // Despesas
  async listExpenses(caseId?: string) {
    return this.client.request("POST", "/expenses/query", { caseId: caseId ?? null, userId: await this.uid(), limit: 50, cursor: "" });
  }

  async createExpense(input: { caseId: string; customerId: string; amount: number; description: string; date: string }) {
    const uid = await this.uid();
    await this.client.request("POST", "/expenses", {
      caseId: input.caseId, customerId: input.customerId, responsibleId: uid, owner: uid,
      expenses: [{ date: toIso(input.date, "12:00"), amount: input.amount, description: input.description, attachments: [] }],
    });
    const list = (await this.listExpenses(input.caseId)) as Obj;
    const found = ((list.expenses as Obj[]) ?? []).find((x) => x.description === input.description);
    return found ? { id: String(found.id), ...found } : { created: true };
  }

  async getExpense(id: string) {
    return this.client.request("GET", `/expenses/${enc(id)}`);
  }

  async deleteExpense(id: string) {
    await this.client.request("DELETE", `/expenses/${enc(id)}`);
    return { deleted: id };
  }

  // Timesheet
  async listActivityTypes() {
    return this.client.request("GET", "/billing/activity-type/get-activities");
  }

  async listTimesheets(caseId?: string) {
    return this.client.request("POST", "/timesheet/query", {
      cursor: null, limit: 50, order: "date", filter: { userId: await this.uid(), caseId: caseId ?? undefined },
    });
  }

  async createTimesheet(input: { caseId: string; customerId: string; date: string; duration: string; description: string; activityType: string }) {
    const uid = await this.uid();
    await this.client.request("POST", "/timesheet/timer/save", {
      caseId: input.caseId, customerId: input.customerId, responsibleId: uid, owner: uid,
      timesheets: [{
        date: toIso(input.date, "12:00"), activityType: input.activityType,
        durationText: input.duration, description: input.description,
      }],
    });
    const list = (await this.listTimesheets(input.caseId)) as Obj;
    const found = ((list.dtos as Obj[]) ?? []).find((x) => x.description === input.description);
    return found ? { id: String(found.id), ...found } : { created: true };
  }

  async saveActivityType(input: { id?: string; name: string; description?: string; value: number }) {
    return this.client.request("POST", "/billing/activity-type/save-activities", {
      activeActivities: [{ ...(input.id ? { id: input.id } : {}), name: input.name, description: input.description ?? "", value: input.value }],
      deletedActivities: [],
    });
  }

  async deleteActivityType(id: string) {
    await this.client.request("POST", "/billing/activity-type/save-activities", { activeActivities: [], deletedActivities: [id] });
    return { deleted: id };
  }

  async deleteTimesheet(id: string) {
    await this.client.request("DELETE", `/timesheet/${enc(id)}/`);
    return { deleted: id };
  }

  // ---------------- Alertas e workflows ----------------

  async listAlerts(toDate?: string, limit = 30) {
    return this.client.request("POST", "/alerts/query", { userId: await this.uid(), toDate: toDate ?? nowBrasilia().date, limit });
  }

  async dismissAlert(alertId: string) {
    await this.client.request("DELETE", `/alerts/${enc(alertId)}/user/${await this.uid()}`);
    return { dismissed: alertId };
  }

  async listWorkflows() {
    return this.client.request("GET", "/activitytemplate/load/all");
  }
}
