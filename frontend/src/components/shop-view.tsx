import { Check, ExternalLink, Plus, Star } from "lucide-react"
import { useMemo, useState } from "react"

import { Picker, SearchBox } from "@/components/filters"
import { ItemDialog } from "@/components/item-dialog"
import { PolishImage } from "@/components/polish-image"
import { StockBadge } from "@/components/stock-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { WishButton } from "@/components/wish-button"
import { useAuth } from "@/hooks/use-data"
import type { Overview, ShopProduct } from "@/lib/api"
import { formatMoney, plural } from "@/lib/format"

const SHOW = [
  ["missing", "In stock, not owned"],
  ["wishlist", "Wishlist"],
  ["last", "Last chance"],
  ["sets", "Boxed sets"],
  ["care", "Base, top & care"],
  ["all", "All polishes"],
] as const
const SORT = [
  ["newest", "Newest first"],
  ["name", "Name"],
  ["price", "Lowest price"],
  ["rating", "Best rated"],
] as const
type Show = (typeof SHOW)[number][0]
type Sort = (typeof SORT)[number][0]

const MATCHES: Record<Show, (p: ShopProduct) => boolean> = {
  missing: (p) => p.kind === "polish" && p.available && !p.owned,
  wishlist: (p) => p.wished,
  last: (p) => p.kind === "polish" && p.available && p.no_restock,
  sets: (p) => p.kind === "set",
  care: (p) => p.kind === "care",
  all: (p) => p.kind === "polish",
}
/** Pulls scores with few reviews toward a typical 4.8, so one 5-star review doesn't beat thousands at 4.9. */
const score = (p: ShopProduct) => (p.rating == null ? 0 : (p.rating * p.reviews + 4.8 * 50) / (p.reviews + 50))

const COMPARE: Record<Sort, (a: ShopProduct, b: ShopProduct) => number> = {
  newest: (a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""),
  name: (a, b) => a.title.localeCompare(b.title),
  price: (a, b) => a.price - b.price || a.title.localeCompare(b.title),
  rating: (a, b) => score(b) - score(a) || a.title.localeCompare(b.title),
}

export function ShopView({ data }: { data: Overview }) {
  const [query, setQuery] = useState("")
  const [show, setShow] = useState<Show>("missing")
  const [group, setGroup] = useState("all")
  const [sort, setSort] = useState<Sort>("newest")

  const [adding, setAdding] = useState<ShopProduct | null>(null)
  const { locked } = useAuth()

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.shop
      .filter(
        (p) =>
          (p.listed || p.wished) &&
          MATCHES[show](p) &&
          (group === "all" || p.collections.includes(group)) &&
          (!q || [p.title, ...p.finishes, ...p.colors, ...p.collections].some((t) => t.toLowerCase().includes(q))),
      )
      .sort(COMPARE[sort])
  }, [data.shop, query, show, group, sort])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <SearchBox label="Search name, finish, color or set" value={query} onChange={setQuery} />
        <Picker label="Show" value={show} onChange={setShow} options={SHOW} />
        <Picker
          label="Set"
          value={group}
          onChange={setGroup}
          options={[
            ["all", "All sets"],
            ...data.collections.map((c) => [c.name, c.name] as const).sort((a, b) => a[0].localeCompare(b[0])),
          ]}
        />
        <Picker label="Sort" value={sort} onChange={setSort} options={SORT} />
      </div>
      <p className="text-sm text-muted-foreground">{plural(visible.length, "item")}</p>
      {visible.length === 0 && (
        <p className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {show === "wishlist" ? "The wishlist is empty. Tap a heart on any polish to add it." : "Nothing matches these filters."}
        </p>
      )}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6">
        {visible.map((p) => (
          <li key={p.id} className="flex flex-col overflow-hidden rounded-xl border bg-card text-sm">
            <a href={p.url} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden>
              <PolishImage photo={p.image} className="w-full rounded-none" />
            </a>
            <div className="flex flex-1 flex-col gap-1 p-3">
              <a href={p.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                {p.title} <ExternalLink className="inline size-3 text-muted-foreground" />
              </a>
              <span className="text-xs text-muted-foreground">
                {[p.finishes.join(", "), p.collections[0]].filter(Boolean).join(" · ")}
              </span>
              {p.rating != null && p.reviews > 0 && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                  <Star className="size-3 fill-current" aria-hidden />
                  <span className="sr-only">Rated</span> {p.rating.toFixed(1)} ({p.reviews.toLocaleString()})
                </span>
              )}
              <div className="mt-auto flex min-h-8 items-center gap-1.5 pt-1">
                <span className="tabular-nums">{formatMoney(p.price)}</span>
                <StockBadge product={p} />
                <span className="ml-auto flex">
                  {p.owned ? (
                    <Badge>
                      <Check /> Owned
                    </Badge>
                  ) : (
                    <>
                      <WishButton product={p} />
                      {!locked && p.kind !== "set" && (
                        <Button variant="ghost" size="icon" aria-label={`Add ${p.title} to the collection`} title="Add to the collection" onClick={() => setAdding(p)}>
                          <Plus />
                        </Button>
                      )}
                    </>
                  )}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {adding && <ItemDialog kind="polishes" product={adding} shop={data.shop} onClose={() => setAdding(null)} />}
    </div>
  )
}
