// Types aligned with docs/types.d.ts (Personal API 2.0)

export type Session = {
  token: string
  accountId: string | null
  expires: number
}

export type User = {
  id: string
  adapter: string
  bot: string
  qq: string
  nickname: string
  disabled: number
  created: number
  lastSeen: number
}

export type Saved = {
  saved: boolean
}

export type Dashboard = {
  day: string
  targets: {
    total: number
    friends: number
    groups: number
  }
  accounts: {
    total: number
    online: number
    expired: number
  }
  sent: {
    success: number
    failed: number
    skipped: number
    unknown: number
    cancelled: number
  }
  lastScheduled: number | null
  nextScheduled: number | null
}

export type LoginState = "online" | "expired" | "unknown"

export type Account = {
  id: string
  uid: string
  name: string
  nickname: string
  enabled: boolean
  paused: boolean
  login: LoginState
  time: string
  template: string
  created: number
  error: string
  targets: number
  sparkEmojiConfigured: boolean
  sparkEmojiExpires: number | null
}

export type Checked = {
  login: LoginState
}

export type Job = {
  id: string
}

export type LoginJobStatus =
  | "queued"
  | "starting"
  | "qr"
  | "scanned"
  | "verify"
  | "verifying"
  | "success"
  | "failed"

export type LoginJob = {
  id: string
  status: LoginJobStatus
  qr?: string
  message?: string
  accountId: string | null
  expires: number
}

export type Cancelled = {
  cancelled: boolean
}

export type ResultStatus =
  | "queued"
  | "sending"
  | "success"
  | "failed"
  | "skipped"
  | "unknown"
  | "cancelled"

export type Conversation = {
  convId: string
  kind: "friend" | "group"
  name: string
  avatar: string
  lastMessage: number
  selected: boolean
  remark: string
  template: string
  today: ResultStatus | null
}

export type Conversations = {
  page: number
  size: number
  total: number
  items: Conversation[]
}

export type SyncResult = {
  count: number
  partial: boolean
}

export type TargetsResult = {
  count: number
}

export type TemplateItem = {
  id: string
  name: string
  template: string
}

export type VariablesMap = {
  account: string
  friend: string
  date: string
  weekday: string
  time: string
  yiyan: string
  from: string
}

export type PreviewResult = {
  parts: {type:'image'|'text'|'sparkEmoji';value:string}[]
  text: string
}

export type Quote = {
  yiyan: string
  from: string
}

export type TaskAccountSummary = {
  accountId: string
  name: string
  success: number
  failed: number
  skipped: number
  unknown: number
  cancelled: number
  total: number
  completed: number
}

export type DiagError = {
  reason: string
  httpStatus: number | null
  bizCode: string
  checkCode: string
  detail: string
  count: number
}

export type Task = {
  id: string
  feedbackCode: string
  version: string
  day: string
  source: "scheduled" | "manual" | "retry"
  status: "running" | "finished" | "interrupted"
  created: number
  finished: number | null
  success: number
  failed: number
  skipped: number
  unknown: number
  cancelled: number
  total: number
  completed: number
  errors: DiagError[]
  accounts: TaskAccountSummary[]
}

export type ResultRow = {
  accountId: string
  convId: string
  name: string
  kind: "friend" | "group"
  status: ResultStatus
  reason: string
  httpStatus: number | null
  bizCode: string
  checkCode: string
  detail: string
  updated: number
}

export type ResultsPage = {
  page: number
  size: number
  total: number
  items: ResultRow[]
}

export type HistoryPage = {
  page: number
  size: number
  total: number
  items: Task[]
}

export type TrendPoint = {
  day: string
  success: number
  failed: number
  skipped: number
  unknown: number
  cancelled: number
  friends: number
  groups: number
  manual: number
  scheduled: number
  avgMs: number
  active: number
  newAccounts: number
  newUsers: number
  successRate: number | null
}
