export type Product = {
  id: number
  title: string
  url: string
  kind: "polish" | "care" | "set" | "other"
  price: number
  available: boolean
  listed: boolean
  image: string | null
  published_at: string | null
  colors: string[]
  /** "#rrggbb", from the store's description or tags */
  color: string | null
  finishes: string[]
  collections: string[]
  retired: boolean
  no_restock: boolean
  low_stock: boolean
  best_seller: boolean
}

export type ShopProduct = Product & {
  owned: boolean
  wished: boolean
  /** average review on Mooncat, out of 5; null until its page has been read */
  rating: number | null
  reviews: number
}

export type Kind = "polishes" | "stamping" | "plates"

export type ItemFields = {
  name: string
  type: string
  price: number
  discount: number
  rating: number | null
  number: string
  /** "#rrggbb"; for polishes, sampled from the swatch unless picked by hand */
  color: string | null
}

export type Item = ItemFields & {
  id: number
  kind: Kind
  total: number
  from_sheet: boolean
  /** fields changed in the dashboard, which win over the sheet */
  edited: string[]
}

export type Purchase = Item & {
  swatch: string | null
}

export type Polish = Purchase & {
  /** order of adding; higher is newer */
  index: number
  finishes: string[]
  /** free: a gift, reward or promo */
  bonus: boolean
  /** sheet price, or the store's price for freebies entered as $0 */
  retail: number
  saved: number
  product: Product | null
  exact: boolean
}

export type Money = {
  spent: number
  discounts: number
  bonus_value: number
  bonus_count: number
  retail: number
  average: number
}

export type CollectionProgress = { name: string; total: number; owned: number; missing: Product[] }

export type StoreEvent = {
  id: number
  product_id: number
  type: "new" | "restocked" | "sold_out" | "price"
  old_price: number | null
  new_price: number | null
  at: number
}

export type SavedSkittle = { id: number; style: string; name: string | null; polishes: string[] }

/** ChatGPT's last answer. Polishes are refs, as in saved skittles. */
export type ChatIdeas = {
  request: string
  at: number
  skittles: { name: string; why: string; polishes: string[] }[]
  buy: { polish: string; why: string }[]
}
export type ChatStatus = {
  needs_password: boolean
  connected: boolean
  email: string | null
  running: boolean
  error: { message: string; limit: boolean } | null
}

/** Mooncat's reward points, from the history pasted by hand */
export type Points = {
  balance: number
  pending: number
  earned: number
  spent: number
  /** most points first */
  sources: { kind: "purchases" | "reviews" | "birthday" | "tiers" | "other" | "corrections"; points: number; times: number }[]
  /** newest first */
  redeemed: { date: string; name: string; points: number; product: Product | null }[]
  tier: string | null
  /** purchases made and needed for the next punch card reward */
  punches: [number, number] | null
  /** dates of the oldest and newest rows */
  since: string
  until: string
}
export type Reward = { name: string; cost: number; available: boolean; product_id: number | null }

export type Overview = {
  polishes: Polish[]
  money: Money
  finishes: { finish: string; count: number }[]
  collections: CollectionProgress[]
  checks: { name: string; message: string }[]
  stamping: Purchase[]
  plates: Item[]
  removed: Item[]
  shop: ShopProduct[]
  events: StoreEvent[]
  /** newest first */
  skittles: SavedSkittle[]
  ideas: ChatIdeas | null
  /** null until a history is pasted */
  points: Points | null
  /** what points buy at the moment, cheapest first */
  rewards: Reward[]
  /** 14-digit barcode -> product id, from the store or learned by scanning */
  barcodes: Record<string, number>
}

export type SourceStatus = { last_sync: number | null; error: string | null }
export type Status = { store: SourceStatus; sheet: SourceStatus; catalog_stale: boolean; details_left: number; syncing: boolean; sheet_connected: boolean }
export type AuthStatus = { required: boolean; authenticated: boolean; private: boolean }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } })
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`
    try {
      const body = await res.json()
      if (body.detail) message = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* not JSON */
    }
    throw new Error(message)
  }
  return res.json()
}

const json = (body: unknown) => JSON.stringify(body)

export const api = {
  overview: () => request<Overview>("/api/overview"),
  status: () => request<Status>("/api/status"),
  refresh: () => request<Status & { refreshed: boolean; retry_in: number }>("/api/refresh", { method: "POST" }),
  addItem: (kind: Kind, fields: Partial<ItemFields>) =>
    request<{ id: number }>("/api/items", { method: "POST", body: json({ kind, ...fields }) }),
  editItem: (id: number, fields: Partial<ItemFields>) =>
    request(`/api/items/${id}`, { method: "PATCH", body: json(fields) }),
  removeItem: (id: number) => request(`/api/items/${id}`, { method: "DELETE" }),
  restoreItem: (id: number) => request(`/api/items/${id}/restore`, { method: "POST" }),
  resetItem: (id: number) => request(`/api/items/${id}/reset`, { method: "POST" }),
  uploadCatalog: (products: unknown[]) =>
    request<{ count: number }>("/api/catalog", { method: "POST", body: json({ products }) }),
  rememberBarcode: (code: string, product_id: number) =>
    request(`/api/barcodes/${code}`, { method: "PUT", body: json({ product_id }) }),
  importPoints: (text: string) => request<{ rows: number }>("/api/points", { method: "POST", body: json({ text }) }),
  removePoints: () => request("/api/points", { method: "DELETE" }),
  setWish: (id: number, wished: boolean) =>
    request(`/api/wishlist/${id}`, { method: "PUT", body: json({ wished }) }),
  saveSkittle: (style: string, polishes: string[], name?: string) =>
    request<{ id: number }>("/api/skittles", { method: "POST", body: json({ style, polishes, name }) }),
  chatgpt: () => request<ChatStatus>("/api/chatgpt"),
  connectChatgpt: (other_account: boolean) =>
    request<{ url: string }>("/api/chatgpt/connect", { method: "POST", body: json({ other_account }) }),
  finishChatgpt: (address: string) => request("/api/chatgpt/finish", { method: "POST", body: json({ address }) }),
  disconnectChatgpt: () => request<{ confirmed: boolean }>("/api/chatgpt", { method: "DELETE" }),
  askChatgpt: (ask: { request: string; buying: boolean; starters: string[][] }) =>
    request("/api/chatgpt/ask", { method: "POST", body: json(ask) }),
  removeSkittle: (id: number) => request(`/api/skittles/${id}`, { method: "DELETE" }),
  sheet: () => request<{ url: string }>("/api/sheet"),
  saveSheet: (url: string) => request<Status>("/api/sheet", { method: "PUT", body: json({ url }) }),
  auth: () => request<AuthStatus>("/api/auth"),
  unlock: (password: string) => request<AuthStatus>("/api/auth/login", { method: "POST", body: json({ password }) }),
  lock: () => request<AuthStatus>("/api/auth/logout", { method: "POST" }),
}
