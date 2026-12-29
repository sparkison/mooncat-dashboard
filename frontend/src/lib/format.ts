export function formatMoney(value: number): string {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" })
}

export function formatRelative(epochSeconds: number | null | undefined, now = Date.now() / 1000): string {
  if (!epochSeconds) return "never"
  const diff = now - epochSeconds
  if (diff < 60) return "just now"
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`
  return `${Math.floor(diff / 86400)} d ago`
}

/** "2026-03-05" as "Mar 5, 2026" */
export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" })
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Asks Shopify's image CDN for a smaller version. */
export function sized(src: string, width: number): string {
  const url = new URL(src)
  url.searchParams.set("width", String(width))
  return url.toString()
}

/** Totals start out as dots, so they aren't on show to anyone who happens to look. */
export const spending = (shown: boolean, amount: number) => (shown ? formatMoney(amount) : "••••")
