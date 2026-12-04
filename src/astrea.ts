/**
 * Operações de alto nível sobre a API do Astrea.
 * Todos os formatos aqui foram validados contra a API real (dez/2026).
 */
import { AstreaClient } from "./client.js";

export type Obj = Record<string, any>;

const TZ_OFFSET = "-03:00"; // horário de Brasília

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-08" + "10:30" (horário de Brasília) -> ISO UTC */
export function toIso(date: string, time = "00:00"): string {
  return new Date(`${date}T${time}:00${TZ_OFFSET}`).toISOString();
}

export function nowBrasilia(): { date: string; time: string } {
  const d = new Date(Date.now() - 3 * 3600_000);
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
  };
}

export function htmlParagraph(text: string): string {
  if (/^\s*</.test(text)) return text;
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

export class Astrea {
  constructor(public client: AstreaClient) {}

  async uid(): Promise<string> {
    const s = await this.client.getSession();
    if (!s.userId) throw new Error("Não foi possível identificar o usuário logado.");
    return s.userId;
  }

  // ---------------- Busca ----------------

  async search(word: string, limit = 15) {
    return this.client.request("POST", "/suggests/public-search", {
      word,
      limit,
      origin: "GENERAL_SEARCH",
      subTypes: [
        "CASE_TITLE", "CONTACT_TITLE", "CONTACT_DOCUMENT", "CONSULTING_SUBJECT", "TASK_TITLE",
        "CASE_FILE", "CASE_FILE_TITLE", "LAWSUIT_NUMBER", "DEADLINE_TITLE", "APPOINTMENT_TITLE", "HEARING_TITLE",
      ],
    });
  }

  async listUsers() {
    return this.client.request("GET", "/suggests/active-users");
  }

  // ---------------- Processos e casos ----------------

  async listCases(opts: { status?: "Active" | "Inactive"; limit?: number; cursor?: string; order?: string } = {}) {
    const uid = Number(await this.uid());
    const order = opts.order ?? "-lastMovement";
    return this.client.request("POST", "/case/query", {
      userId: uid,
      limit: opts.limit ?? 30,
      queryCursor: opts.cursor ?? "",
      currentOrder: order,
      queryDTO: {
        contacts: [], lawsuitTypes: [], titles: [], folders: [], courts: [], stakeholderRoles: [],
        divisionNames: [], numbers: [], userId: uid, order, types: [], instances: [],
        status: opts.status ?? "Active", tagIds: [], treeView: false, onlyImportant: null, notUpdated: null,
        isFromContactScreen: false, treeMode: false, historiesMovement: null, createddate: null,
        shareddate: null, endeddate: null, users: [], team: null,
      },
    });
  }

  async getCase(caseId: string) {
    return this.client.request("GET", `/case/${enc(caseId)}/details`, undefined, {
      query: { userId: await this.uid() },
    });
  }

  async getCaseRaw(caseId: string): Promise<Obj> {
    return this.client.endpoint("folders", "getCaseById", undefined, "GET", { id: caseId, userId: await this.uid() });
  }

  async getCaseCustomers(caseId: string) {
    return this.client.request("GET", `/case/${enc(caseId)}/customers`);
  }

  async listCaseEvents(caseId: string, type: "TASK" | "APPOINTMENT" | "DEADLINE" | "HEARING", cursor = "") {
    return this.client.request("POST", `/case/${enc(caseId)}/events/user/${await this.uid()}`, {
      caseEventType: type,
      cursor,
    });
  }

  async createCase(input: { title: string; customerId: string; description?: string; observation?: string; responsibleId?: string; sharingType?: string }) {
    const uid = await this.uid();
    const res: Obj = await this.client.endpoint("folders", "saveCase", {
      title: input.title,
      description: input.description ?? "",
      observation: input.observation ?? "",
      customers: [{ id: input.customerId, main: true }],
      customerId: input.customerId,
      responsibleId: input.responsibleId ?? uid,
      sharingType: input.sharingType ?? "1",
      caseType: "CTE_CASE",
      status: "Active",
      case: true,
    }, "POST", { userId: uid });
    return { id: res?.folder?.id ?? res?.id, response: res?.response };
  }

  async updateCase(caseId: string, changes: { title?: string; description?: string; observation?: string; responsibleId?: string }) {
    const current = await this.getCaseRaw(caseId);
    const body: Obj = { ...current };
    for (const [k, v] of Object.entries(changes)) if (v !== undefined) body[k] = v;
    const res: Obj = await this.client.endpoint("folders", "saveCase", body, "POST", { userId: await this.uid() });
    return { id: res?.folder?.id ?? caseId, response: res?.response };
  }

  async deleteCase(caseId: string) {
    await this.client.endpoint("folders", "delete", undefined, "GET", { id: caseId, userId: await this.uid() });
    return { deleted: caseId };
  }

  // ---------------- Andamentos (históricos) ----------------

  async getCaseHistory(caseId: string) {
    return this.client.request("GET", `/historical/${enc(caseId)}/resume`);
  }

  async getHistory(historyId: string) {
    return this.client.request("GET", `/historical/${enc(historyId)}`);
  }

  async saveHistory(input: { caseId: string; text: string; date?: string; time?: string; id?: string; responsibleId?: string }) {
    const uid = await this.uid();
    const now = nowBrasilia();
    const date = input.date ?? now.date;
    const time = input.time ?? now.time;
    return this.client.endpoint("histories", "saveHistoricalByCase", {
      id: input.id ?? null,
      caseId: input.caseId,
      rootCaseId: null,
      historicalParentId: null,
      clippingId: null,
      type: "MANUALLY",
      tagIds: [],
      description: htmlParagraph(input.text),
      responsible: input.responsibleId ?? uid,
      date: toIso(date, time),
      historicalTime: time,
      dateStr: `${date} ${time}:00`,
      userId: uid,
    });
  }

  async deleteHistory(historyId: string) {
    await this.client.request("DELETE", `/historical/${enc(historyId)}`);
    return { deleted: historyId };
  }

  // ---------------- Contatos ----------------

  async listContacts(text = "", opts: { limit?: number; cursor?: string | null } = {}) {
    return this.client.request("POST", "/contact/all", {
      queryCursor: opts.cursor ?? null,
      limit: opts.limit ?? 30,
      userId: await this.uid(),
      queryDTO: {
        startsWith: [], text, type: "", order: "nameUpperCase",
        customerNotificationTypeFilter: "ALL", customerNotification: ["AUTOMATIC_HISTORIES", "CLIPPING"],
        birthMonth: 0, selectedTagsIds: [], state: "", customerNotificationArtificialIntelligenceFilter: "ALL",
      },
    });
  }

  async getContact(contactId: string): Promise<Obj> {
    return this.client.request("GET", `/contact/${enc(contactId)}/details`);
  }

  async findContactByDocument(doc: string) {
    return this.client.request("GET", `/contact/query/doc/${enc(doc.replace(/\D/g, ""))}`);
  }

  async createContact(input: { name: string; kind?: "PERSON" | "COMPANY"; email?: string; phone?: string; notes?: string }) {
    const res: Obj = await this.client.request("POST", "/contact/save", {
      contactKind: input.kind ?? "PERSON",
      name: input.name,
      classification: 2,
      title: 0,
      emails: input.email ? [{ type: "", address: input.email, valid: true }] : [],
      telephones: input.phone ? [{ type: "", operator: "", number: input.phone }] : [],
      addresses: [],
      webSites: [],
      tagsIds: [],
      bankingAccountInfoDTO: {},
      simpleNational: false,
      company: null,
    });
    return { id: res?.response };
  }

  async updateContact(contactId: string, changes: { name?: string; email?: string; phone?: string }) {
    const cur = await this.getContact(contactId);
    const body: Obj = { ...cur, id: contactId };
    if (changes.name !== undefined) body.name = changes.name;
    if (changes.email !== undefined) body.emails = [{ type: "", address: changes.email, valid: true }];
    if (changes.phone !== undefined) body.telephones = [{ type: "", operator: "", number: changes.phone }];
    const res: Obj = await this.client.request("POST", "/contact/save", body);
    return { id: res?.response ?? contactId };
  }

  async deleteContact(contactId: string) {
    const can: Obj = await this.client.request("GET", `/contact/can-delete/${enc(contactId)}`);
    if (can?.response === false) throw new Error("O Astrea não permite excluir este contato (provavelmente está vinculado a processos/casos).");
    const res: Obj = await this.client.request("DELETE", `/contact/${enc(contactId)}`);
    return { deleted: contactId, response: res?.response };
  }

  // ---------------- Tarefas ----------------

  async listTaskLists() {
    return this.client.endpoint<Obj>("workspace", "getAllTaskLists", undefined, "GET", { userId: await this.uid() });
  }

  private async defaultTaskListId(): Promise<string> {
    const r: Obj = await this.listTaskLists();
    const lists: Obj[] = r?.taskLists ?? [];
    const l = lists.find((x) => x.defaultList) ?? lists[0];
    if (!l) throw new Error("Nenhuma lista de tarefas encontrada.");
    return String(l.id);
  }

  async getTask(taskId: string): Promise<Obj> {
    return this.client.endpoint<Obj>("workspace", "getTaskWithComments", {
      taskId,
      userId: await this.uid(),
      bringAllComments: true,
    });
  }

  async createTask(input: { description: string; dueDate?: string; caseId?: string; responsibleId?: string; priority?: number; taskListId?: string }) {
    const uid = await this.uid();
    const listId = input.taskListId ?? (await this.defaultTaskListId());
    const res: Obj = await this.client.endpoint("workspace", "saveTaskWithList", {
      taskInfoDTO: {
        description: input.description,
        dueDate: input.dueDate ?? nowBrasilia().date,
        priority: input.priority ?? 2,
        responsibleId: input.responsibleId ?? uid,
        ownerId: uid,
        tagIds: [],
        caseId: input.caseId ?? null,
        idCurrentTaskList: listId,
        currentListId: listId,
      },
      idCurrentTaskList: listId,
      idUser: uid,
      isDeadline: false,
    });
    return { id: res?.id ?? res?.taskId, description: res?.description, dueDate: res?.dueDate };
  }

  async updateTask(taskId: string, changes: { description?: string; dueDate?: string; responsibleId?: string; priority?: number }) {
    const uid = await this.uid();
    const t: Obj = await this.client.endpoint("workspace", "loadEditTask", undefined, "POST", { taskId, userId: uid });
    const info: Obj = { ...t, id: taskId, idCurrentTaskList: t.currentListId };
    delete info.caseDTO;
    for (const [k, v] of Object.entries(changes)) if (v !== undefined) info[k] = v;
    const res: Obj = await this.client.endpoint("workspace", "saveTaskWithList", {
      taskInfoDTO: info,
      idCurrentTaskList: t.currentListId,
      idOldTaskList: t.oldListId ?? t.currentListId,
      idUser: uid,
      isDeadline: false,
    });
    return { id: res?.id ?? taskId, description: res?.description, dueDate: res?.dueDate };
  }

  async setTaskDone(taskId: string, done: boolean) {
    const uid = await this.uid();
    const t = await this.getTask(taskId);
    await this.client.endpoint("workspace", "changeTaskStatus", undefined, "GET", {
      taskId,
      userId: uid,
      taskVersion: t.version,
      status: done,
    });
    return { id: taskId, done };
  }

  async deleteTask(taskId: string) {
    const uid = await this.uid();
    const t = await this.getTask(taskId);
    const res: Obj = await this.client.endpoint("workspace", "deleteTask", {
      taskId,
      taskVersion: t.version,
      taskListId: null,
      userId: uid,
    });
    return { deleted: taskId, trashCanId: res?.idTrashCan };
  }

  // ---------------- Compromissos (agenda) ----------------

  async getAppointment(id: string) {
    return this.client.request("GET", `/appointments/${enc(id)}`);
  }

  async listCaseAppointments(caseId: string) {
    return this.client.request("GET", `/appointments/case/${enc(caseId)}`);
  }

  private async appointmentBody(input: {
    description: string; date: string; start?: string; end?: string; allDay?: boolean;
    caseId?: string; details?: string; address?: string; responsibleId?: string; id?: string;
  }): Promise<Obj> {
    const uid = await this.uid();
    const start = input.start ?? "09:00";
    const end = input.end ?? start;
    const [hs, ms] = start.split(":");
    const [he, me] = end.split(":");
    const ymd = input.date.replace(/-/g, "");
    return {
      ...(input.id ? { id: input.id } : {}),
      description: input.description,
      descriptionDetails: input.details ?? "",
      address: input.address ?? "",
      allDay: input.allDay ?? false,
      responsibleId: input.responsibleId ?? uid,
      owner: uid,
      userId: uid,
      caseId: input.caseId ?? null,
      rootCaseId: input.caseId ?? null,
      notifyCustomers: false,
      notifyCustomersEmails: [],
      reminders: [],
      contactTypeEnum: "INTERNAL_USER",
      alertTimeUnit: "TUE_HOURS",
      secondAlertNumTimeUnit: 0,
      secondAlertTimeUnit: "TUE_HOURS",
      fromDate: toIso(input.date, start),
      toDate: toIso(input.date, end),
      timeStart: start,
      timeEnd: end,
      beginDate: ymd,
      endDate: ymd,
      hourStart: hs,
      minStart: ms,
      hourEnd: he,
      minEnd: me,
      timeFromTo: `${start} - ${end}`,
      intDate: Number(ymd),
      intTime: Number(`${hs}${ms}00`),
      isHearing: false,
    };
  }

  async createAppointment(input: Parameters<Astrea["appointmentBody"]>[0]) {
    const res: Obj = await this.client.request("POST", "/appointments", await this.appointmentBody(input));
    return { id: res?.id != null ? String(res.id) : undefined, description: res?.description, time: res?.timeFromTo };
  }

  async updateAppointment(id: string, input: Parameters<Astrea["appointmentBody"]>[0]) {
    const res: Obj = await this.client.request("POST", "/appointments", await this.appointmentBody({ ...input, id }));
    return { id, description: res?.description, time: res?.timeFromTo };
  }

  async deleteAppointment(id: string) {
    await this.client.request("DELETE", `/appointments/${enc(id)}`);
    return { deleted: id };
  }

  // ---------------- Publicações ----------------

  async listClippings(status: "RECEIVED" | "ASSIGNED" | "REJECTED" = "RECEIVED", opts: { page?: number; limit?: number; caseId?: string } = {}) {
    return this.client.request("POST", "/clipping-service/query", {
      order: "-releaseDate", cursor: "", page: opts.page ?? 0, limit: opts.limit ?? 30,
      caseId: opts.caseId ?? null, caseTitle: null, fromDate: null, toDate: null, endCreateDate: null,
      customerId: null, dateFilter: null, clippingTypeFilter: null, subpoenaStatusFilter: null,
      caseStatusFilter: null, status, clippingSearchName: null, state: null, userId: await this.uid(),
      caseResponsibleId: null, dateToShow: "CLIPPING_DATE",
    });
  }
}

export const enc = encodeURIComponent;
