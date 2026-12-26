import { Gift, Pencil, Plus } from "lucide-react"
import { useMemo, useState } from "react"

import { Picker, SearchBox } from "@/components/filters"
import { ItemDialog } from "@/components/item-dialog"
import { PolishImage } from "@/components/polish-image"
import { Stars } from "@/components/stars"
import { StockBadge } from "@/components/stock-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useAuth, useItems } from "@/hooks/use-data"
import type { Overview, Polish } from "@/lib/api"
import { compareRainbow } from "@/lib/color"
import { formatMoney, plural } from "@/lib/format"

const SHOW = [
  ["all", "All polishes"],
  ["unrated", "Not rated yet"],
  ["favorites", "Five stars"],
  ["bonus", "Free bonuses"],
  ["retired", "Retired by Mooncat"],
] as const
const SORT = [
  ["newest", "Newest first"],
  ["rainbow", "Rainbow"],
  ["name", "Name"],
  ["rating", "Rating"],
  ["saved", "Most saved"],
] as const
type Show = (typeof SHOW)[number][0]
type Sort = (typeof SORT)[number][0]

const MATCHES: Record<Show, (p: Polish) => boolean> = {
  all: () => true,
  unrated: (p) => p.rating == null,
  favorites: (p) => p.rating === 5,
  bonus: (p) => p.bonus,
  retired: (p) => !!p.product?.retired,
}
const COMPARE: Record<Sort, (a: Polish, b: Polish) => number> = {
  newest: (a, b) => b.index - a.index,
  rainbow: (a, b) => compareRainbow(a.color, b.color) || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name),
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.name.localeCompare(b.name),
  saved: (a, b) => b.saved - a.saved || a.name.localeCompare(b.name),
}

export function CollectionView({ data }: { data: Overview }) {
  const [query, setQuery] = useState("")
  const [show, setShow] = useState<Show>("all")
  const [finish, setFinish] = useState("all")
  const [sort, setSort] = useState<Sort>(() => SORT.find(([k]) => k === localStorage.getItem("collection-sort"))?.[0] ?? "newest")
  const changeSort = (v: Sort) => {
    setSort(v)
    localStorage.setItem("collection-sort", v)
  }

  const [editing, setEditing] = useState<Polish | "new" | null>(null)
  const { locked } = useAuth()
  const { save } = useItems()

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.polishes
      .filter(
        (p) =>
          MATCHES[show](p) &&
          (finish === "all" || p.finishes.includes(finish)) &&
          (!q || [p.name, p.type, ...(p.product?.collections ?? []), ...(p.product?.colors ?? [])].some((t) => t.toLowerCase().includes(q))),
      )
      .sort(COMPARE[sort])
  }, [data.polishes, query, show, finish, sort])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <SearchBox label="Search name, finish, color or set" value={query} onChange={setQuery} />
        <Picker label="Show" value={show} onChange={setShow} options={SHOW} />
        <Picker
          label="Finish"
          value={finish}
          onChange={setFinish}
          options={[["all", "All finishes"], ...data.finishes.map((f) => [f.finish, f.finish] as const)]}
        />
        <Picker label="Sort" value={sort} onChange={changeSort} options={SORT} />
      </div>
      <div className="flex min-h-8 items-center justify-between">
        <p className="text-sm text-muted-foreground">{plural(visible.length, "polish", "polishes")}</p>
        {!locked && (
          <Button onClick={() => setEditing("new")}>
            <Plus /> Add polish
          </Button>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6">
        {visible.map((p) => (
          <li key={p.id} className="relative flex flex-col items-center gap-3 rounded-xl border bg-card p-4 text-center text-sm">
            {!locked && (
              <Button variant="ghost" size="icon" className="absolute top-1.5 right-1.5" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
                <Pencil />
              </Button>
            )}
            <PolishImage swatch={p.swatch} photo={p.product?.image} className="w-full max-w-36" />
            <div className="flex w-full flex-1 flex-col items-center gap-1">
              {p.product ? (
                <a href={p.product.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                  {p.name}
                </a>
              ) : (
                <span className="font-medium">{p.name}</span>
              )}
              <span className="text-xs text-muted-foreground">{p.type}</span>
            </div>
            <Stars
              rating={p.rating}
              onRate={locked ? undefined : (rating) => save.mutate({ id: p.id, kind: "polishes", fields: { rating } })}
            />
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {p.bonus ? (
                <Badge variant="secondary">
                  <Gift /> Free
                </Badge>
              ) : (
                <span className="tabular-nums">{formatMoney(p.total)}</span>
              )}
              {p.saved > 0 && <s className="text-xs text-muted-foreground tabular-nums">{formatMoney(p.retail)}</s>}
              {p.product?.retired && <StockBadge product={p.product} />}
            </div>
          </li>
        ))}
      </ul>
      {editing && (
        <ItemDialog kind="polishes" item={editing === "new" ? undefined : editing} shop={data.shop} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}
