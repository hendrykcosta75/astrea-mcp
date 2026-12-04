/**
 * Cliente HTTP para a API interna do Astrea (app.astrea.net.br).
 *
 * Fluxo de autenticação (mapeado a partir do front-end web do Astrea):
 *   POST {API_DOMAIN}/api/v2/session/login            body: { username, password }
 *     -> 200 com os dados do usuário, incluindo `session` (token)
 *     -> 403 quando a conta exige 2FA
 *   POST {API_DOMAIN}/api/v2/session/login/two-factor  body: { code }  (usa os cookies do passo anterior)
 *   Demais chamadas: header `Authorization: Bearer <session>`
 *
 * Além da API REST v2, parte das operações do Astrea usa Google Cloud Endpoints em
 *   {API_DOMAIN}/_ah/api/<api>/v1/<método>
 */

export interface AstreaConfig {
  email: string;
  password: string;
  otp?: string;
  apiDomain: string;
  userAgent: string;
}

/** O Astrea bloqueia (403) requisições sem User-Agent de navegador. */
export const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface AstreaSession {
  token: string;
  userId?: string;
  user: Record<string, unknown>;
}

export class AstreaError extends Error {
  constructor(
    message: string,
    public status?: number,
    public body?: unknown,
  ) {
    super(message);
    this.name = "AstreaError";
  }
}

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export class AstreaClient {
  private session?: AstreaSession;
  private loginPromise?: Promise<AstreaSession>;
  private cookies = new Map<string, string>();

  constructor(private config: AstreaConfig) {}

  static fromEnv(env: NodeJS.ProcessEnv = process.env): AstreaClient {
    const email = env.ASTREA_EMAIL;
    const password = env.ASTREA_PASSWORD;
    if (!email || !password) {
      throw new Error(
        "Defina ASTREA_EMAIL e ASTREA_PASSWORD (veja .env.example).",
      );
    }
    return new AstreaClient({
      email,
      password,
      otp: env.ASTREA_OTP || undefined,
      apiDomain: (env.ASTREA_API_DOMAIN || "https://app.astrea.net.br").replace(/\/+$/, ""),
      userAgent: env.ASTREA_USER_AGENT || DEFAULT_USER_AGENT,
    });
  }

  get apiBase(): string {
    return `${this.config.apiDomain}/api/v2`;
  }

  async getSession(): Promise<AstreaSession> {
    if (this.session) return this.session;
    if (!this.loginPromise) {
      this.loginPromise = this.login().finally(() => {
        this.loginPromise = undefined;
      });
    }
    return this.loginPromise;
  }

  /** Faz login e guarda o token de sessão. */
  async login(): Promise<AstreaSession> {
    const res = await this.rawFetch("POST", `${this.apiBase}/session/login`, {
      username: this.config.email,
      password: this.config.password,
    });
    let data = await parseBody(res);

    if (res.status === 403 || hasError(data)) {
      const code = errorCode(data);
      const needsOtp = res.status === 403 && /two.?factor|otp|2fa/i.test(JSON.stringify(data ?? ""));
      if (needsOtp || (res.status === 403 && code !== undefined)) {
        if (!this.config.otp) {
          throw new AstreaError(
            "A conta exige autenticação em dois fatores. Defina ASTREA_OTP com o código atual e reinicie o conector.",
            res.status,
            data,
          );
        }
        const otpRes = await this.rawFetch("POST", `${this.apiBase}/session/login/two-factor`, {
          code: String(this.config.otp),
        });
        data = await parseBody(otpRes);
        if (!otpRes.ok || hasError(data)) {
          throw new AstreaError("Falha na verificação 2FA do Astrea.", otpRes.status, data);
        }
      } else {
        throw new AstreaError(
          `Falha no login do Astrea: ${errorMessage(data) ?? res.statusText}`,
          res.status,
          data,
        );
      }
    } else if (!res.ok) {
      throw new AstreaError(`Falha no login do Astrea (HTTP ${res.status}).`, res.status, data);
    }

    const user = (data ?? {}) as Record<string, unknown>;
    const token = (user.session ?? user.sessionId ?? user.token) as string | undefined;
    if (!token) {
      throw new AstreaError(
        "Login respondeu sem token de sessão (campo `session`). O formato da API pode ter mudado.",
        res.status,
        redact(user),
      );
    }
    const userId = (user.id ?? user.userId ?? user.uid) as string | number | undefined;
    this.session = { token, userId: userId !== undefined ? String(userId) : undefined, user };
    return this.session;
  }

  async logout(): Promise<void> {
    if (!this.session) return;
    try {
      await this.request("POST", "/session/logout", { session: this.session.token }, { retry: false });
    } finally {
      this.session = undefined;
      this.cookies.clear();
    }
  }

  /**
   * Chamada autenticada à API REST v2. `path` é relativo a /api/v2 (ex.: "/case/123/details").
   * Em caso de 401, refaz o login uma vez e repete a chamada.
   */
  async request<T = unknown>(
    method: HttpMethod,
    path: string,
    body?: unknown,
    opts: { query?: Record<string, unknown>; retry?: boolean } = {},
  ): Promise<T> {
    const url = buildUrl(`${this.apiBase}${path.startsWith("/") ? path : `/${path}`}`, opts.query);
    return this.authed<T>(method, url, body, opts.retry ?? true);
  }

  /** Chamada autenticada a um método do Cloud Endpoints: /_ah/api/<api>/v1/<method>. */
  async endpoint<T = unknown>(
    api: string,
    methodPath: string,
    body?: unknown,
    httpMethod: HttpMethod = "POST",
    query?: Record<string, unknown>,
  ): Promise<T> {
    const url = buildUrl(
      `${this.config.apiDomain}/_ah/api/${encodeURIComponent(api)}/v1/${methodPath.replace(/^\/+/, "")}`,
      query,
    );
    return this.authed<T>(httpMethod, url, body, true, { AstreaWeb: "true" });
  }

  private async authed<T>(
    method: HttpMethod,
    url: string,
    body: unknown,
    retry: boolean,
    extraHeaders: Record<string, string> = {},
  ): Promise<T> {
    const session = await this.getSession();
    const res = await this.rawFetch(method, url, body, {
      Authorization: `Bearer ${session.token}`,
      ...extraHeaders,
    });
    if (res.status === 401 && retry) {
      this.session = undefined;
      return this.authed<T>(method, url, body, false, extraHeaders);
    }
    const data = await parseBody(res);
    if (!res.ok) {
      throw new AstreaError(
        `Astrea respondeu HTTP ${res.status} em ${method} ${new URL(url).pathname}: ${errorMessage(data) ?? res.statusText}`,
        res.status,
        data,
      );
    }
    return data as T;
  }

  private async rawFetch(
    method: HttpMethod,
    url: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const h: Record<string, string> = {
      Accept: "application/json, text/plain, */*",
      "User-Agent": this.config.userAgent,
      "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
      Origin: "https://astrea.net.br",
      Referer: "https://astrea.net.br/",
      ...headers,
    };
    if (body !== undefined && method !== "GET") h["Content-Type"] = "application/json";
    if (this.cookies.size) {
      h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    const res = await fetch(url, {
      method,
      headers: h,
      body: body !== undefined && method !== "GET" ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const idx = pair.indexOf("=");
      if (idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
    return res;
  }
}

function buildUrl(base: string, query?: Record<string, unknown>): string {
  if (!query) return base;
  const u = new URL(base);
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === "") continue;
    u.searchParams.set(k, String(v));
  }
  return u.toString();
}

async function parseBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function hasError(data: unknown): boolean {
  return !!data && typeof data === "object" && "error" in (data as object) && !!(data as any).error;
}

function errorCode(data: unknown): unknown {
  return (data as any)?.error?.code ?? (data as any)?.code;
}

function errorMessage(data: unknown): string | undefined {
  const e = (data as any)?.error ?? data;
  if (typeof e === "string") return e.slice(0, 300);
  return e?.errorMessage ?? e?.message;
}

/** Remove campos sensíveis antes de exibir dados do usuário. */
export function redact(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = /session|token|pass|secret|hash/i.test(k) ? "[oculto]" : v;
  }
  return out;
}
