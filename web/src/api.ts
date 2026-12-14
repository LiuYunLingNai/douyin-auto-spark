import type {
  Account,
  Cancelled,
  Checked,
  Conversations,
  Dashboard,
  HistoryPage,
  Job,
  LoginJob,
  PreviewResult,
  Quote,
  ResultsPage,
  Saved,
  Session,
  SyncResult,
  TargetsResult,
  Task,
  TemplateItem,
  TrendPoint,
  User,
  VariablesMap,
} from "./types"

export class ApiError extends Error {
  status: number
  code: number
  constructor(status: number, code: number, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

// Token lives strictly in page memory; never written to localStorage, sessionStorage, or cookies.
let memoryToken: string | null = null
let authErrorHandler: ((err: ApiError) => void) | null = null

export function setSessionToken(token: string | null) {
  memoryToken = token
}

export function getSessionToken(): string | null {
  return memoryToken
}

export function onAuthError(handler: ((err: ApiError) => void) | null) {
  authErrorHandler = handler
}

type QueryRecord = Record<string, string | number | boolean | undefined | null>

function buildQuery(params?: QueryRecord): string {
  if (!params) return ""
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      qs.set(k, String(v))
    }
  }
  const s = qs.toString()
  return s ? `?${s}` : ""
}

async function request<T>(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  options?: { body?: unknown; query?: QueryRecord; auth?: boolean },
): Promise<T> {
  const needsAuth = options?.auth !== false
  const headers: Record<string, string> = {}
  if (needsAuth && memoryToken) {
    headers["Authorization"] = `Bearer ${memoryToken}`
  }

  let bodyStr: string | undefined
  if (method !== "GET" && options?.body !== undefined) {
    headers["Content-Type"] = "application/json"
    bodyStr = JSON.stringify(options.body)
  }

  let res: Response
  try {
    const url = new URL(`api/v1${path}${buildQuery(options?.query)}`, document.baseURI)
    res = await fetch(url, {
      method,
      headers,
      body: bodyStr,
      credentials: "same-origin",
      cache: "no-store",
    })
  } catch {
    throw new ApiError(0, 0, "网络连接失败，请检查服务是否正常运行")
  }

  let payload: { code?: number; message?: string; data?: T } | null = null
  try {
    payload = (await res.json()) as { code?: number; message?: string; data?: T }
  } catch {
    payload = null
  }

  if (!res.ok || !payload || payload.code !== 0) {
    const status = res.status || 500
    const code = payload?.code ?? status
    const message = payload?.message || fallbackMessage(status)
    const err = new ApiError(status, code, message)
    if (needsAuth && (status === 401 || status === 403) && authErrorHandler) {
      authErrorHandler(err)
    }
    throw err
  }

  return payload.data as T
}

function fallbackMessage(status: number): string {
  switch (status) {
    case 400:
      return "请求参数不正确"
    case 401:
      return "链接或登录已失效，请返回私聊重新获取"
    case 403:
      return "账号已被管理员停用"
    case 404:
      return "请求的记录不存在或无权访问"
    case 409:
      return "当前操作存在冲突，请刷新后重试"
    case 413:
      return "提交内容过大，超出长度限制"
    case 502:
      return "抖音桥接服务异常，请稍后重试"
    default:
      return "服务暂时不可用，请稍后重试"
  }
}

// Guard single-use ticket exchange against React StrictMode double-effects.
const exchangeInFlight = new Map<string, Promise<Session>>()

export const api = {
  uploadImage:(base64:string)=>request<{id:string;marker:string}>('POST','/images',{body:{base64}}),
  importImage:(url:string)=>request<{id:string;marker:string}>('POST','/images/import',{body:{url}}),
  images:()=>request<{id:string;mime:string;bytes:number;created:number}[]>('GET','/images'),
  image:(id:string)=>request<{dataUrl:string}>('GET','/images/'+encodeURIComponent(id)),
  removeImage:(id:string)=>request<Saved>('DELETE','/images/'+encodeURIComponent(id)),
  exchangeTicket(ticket: string): Promise<Session> {
    const existing = exchangeInFlight.get(ticket)
    if (existing) return existing
    const p = request<Session>("POST", "/auth/exchange", {
      body: { ticket },
      auth: false,
    }).finally(() => {
      // Keep resolved/rejected promise only during mount cycle
      setTimeout(() => exchangeInFlight.delete(ticket), 5000)
    })
    exchangeInFlight.set(ticket, p)
    return p
  },

  me: () => request<User>("GET", "/auth/me"),
  logout: () => request<Saved>("POST", "/auth/logout", { body: {} }),
  dashboard: () => request<Dashboard>("GET", "/dashboard"),

  accounts: () => request<Account[]>("GET", "/accounts"),
  account: (id: string) => request<Account>("GET", `/accounts/${encodeURIComponent(id)}`),
  patchAccount: (
    id: string,
    patch: Partial<Pick<Account, "name" | "time" | "enabled" | "template">> & { sparkEmojiUrl?: string },
  ) => request<Account>("PATCH", `/accounts/${encodeURIComponent(id)}`, { body: patch }),
  unbindAccount: (id: string, confirm: string) =>
    request<Saved>("DELETE", `/accounts/${encodeURIComponent(id)}`, { body: { confirm } }),
  checkAccount: (id: string) =>
    request<Checked>("POST", `/accounts/${encodeURIComponent(id)}/check`, { body: {} }),

  startLoginNew: (name: string) => request<Job>("POST", "/login", { body: { name } }),
  startLoginRelogin: (accountId: string) => request<Job>("POST", "/login", { body: { accountId } }),
  getLogin: (id: string) => request<LoginJob>("GET", `/login/${encodeURIComponent(id)}`),
  verifyLogin: (id: string, code: string) =>
    request<LoginJob>("POST", `/login/${encodeURIComponent(id)}/verify`, { body: { code } }),
  cancelLogin: (id: string) =>
    request<Cancelled>("DELETE", `/login/${encodeURIComponent(id)}`),

  conversations: (
    accountId: string,
    query: {
      page?: number
      size?: number
      kind?: "" | "friend" | "group"
      selected?: "" | "true" | "false"
      search?: string
    },
  ) =>
    request<Conversations>("GET", `/accounts/${encodeURIComponent(accountId)}/conversations`, {
      query,
    }),

  syncConversations: (accountId: string) =>
    request<SyncResult>("POST", `/accounts/${encodeURIComponent(accountId)}/conversations/sync`, {
      body: {},
    }),

  editConversation: (
    accountId: string,
    convId: string,
    patch: { selected?: boolean; remark?: string; template?: string },
  ) =>
    request<Saved>(
      "PATCH",
      `/accounts/${encodeURIComponent(accountId)}/conversations/${encodeURIComponent(convId)}`,
      { body: patch },
    ),

  replaceTargets: (accountId: string, convIds: string[]) =>
    request<TargetsResult>("PUT", `/accounts/${encodeURIComponent(accountId)}/targets`, {
      body: { convIds },
    }),

  // Hydrate all selected convIds across all pages to keep PUT /targets safe across pagination.
  async fetchAllSelectedConvIds(accountId: string): Promise<string[]> {
    const collected: string[] = []
    let page = 1
    while (true) {
      const res = await this.conversations(accountId, {
        selected: "true",
        page,
        size: 200,
      })
      for (const item of res.items) {
        collected.push(item.convId)
      }
      if (collected.length >= res.total || res.items.length === 0) break
      page += 1
    }
    return collected
  },

  templates: () => request<TemplateItem[]>("GET", "/templates"),
  createTemplate: (name: string, template: string) =>
    request<TemplateItem>("POST", "/templates", { body: { name, template } }),
  updateTemplate: (id: string, patch: { name?: string; template?: string }) =>
    request<TemplateItem>("PATCH", `/templates/${encodeURIComponent(id)}`, { body: patch }),
  deleteTemplate: (id: string) =>
    request<Saved>("DELETE", `/templates/${encodeURIComponent(id)}`),
  templateVariables: () => request<VariablesMap>("GET", "/templates/variables"),
  previewTemplate: (payload: { template: string; friend?: string; account?: string }) =>
    request<PreviewResult>("POST", "/templates/preview", { body: payload }),
  yiyan: () => request<Quote>("GET", "/yiyan"),

  runSpark: (payload: { accountId?: string; convIds?: string[] }) =>
    request<Job>("POST", "/spark/run", { body: payload }),
  getTask: (id: string) => request<Task>("GET", `/tasks/${encodeURIComponent(id)}`),
  getTaskResults: (
    id: string,
    query: { page?: number; size?: number; status?: string; accountId?: string },
  ) => request<ResultsPage>("GET", `/tasks/${encodeURIComponent(id)}/results`, { query }),
  retryTask: (id: string) =>
    request<Job>("POST", `/tasks/${encodeURIComponent(id)}/retry`, { body: {} }),

  history: (query: {
    page?: number
    size?: number
    day?: string
    source?: string
    accountId?: string
    status?: string
  }) => request<HistoryPage>("GET", "/history", { query }),

  statistics: (days: 7 | 30 = 7) =>
    request<TrendPoint[]>("GET", "/statistics", { query: { days } }),
}
