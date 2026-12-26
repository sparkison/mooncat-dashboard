import { ExternalLink, Gift, Pencil, Plus, ScanBarcode } from "lucide-react"
import { useMemo, useState } from "react"

import { Picker, SearchBox } from "@/components/filters"
import { ItemDialog } from "@/components/item-dialog"
import { PolishImageWithColor } from "@/components/polish-image"
import { ScanDialog } from "@/components/scan-dialog"
import { Stars } from "@/components/stars"
import { StockBadge } from "@/components/stock-badge"
import { StoreLink } from "@/components/store-link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { WishButton } from "@/components/wish-button"
import { useAuth, useItems } from "@/hooks/use-data"
import type { Overview, Polish, ShopProduct } from "@/lib/api"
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
const GAPS = [
  ["none", "Missing: hidden"], // first is the default
  ["stock", "Missing: in stock"],
  ["all", "Missing: all"],
] as const
type Show = (typeof SHOW)[number][0]
type Sort = (typeof SORT)[number][0]
type Gaps = (typeof GAPS)[number][0]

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

function useSaved<T extends string>(key: string, options: readonly (readonly [T, string])[]): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => options.find(([k]) => k === localStorage.getItem(key))?.[0] ?? options[0][0])
  return [
    value,
    (v) => {
      setValue(v)
      localStorage.setItem(key, v)
    },
  ]
}

export function CollectionView({ data }: { data: Overview }) {
  const [query, setQuery] = useState("")
  const [show, setShow] = useState<Show>("all")
  const [finish, setFinish] = useState("all")
  const [sort, setSort] = useSaved<Sort>("collection-sort", SORT)
  const [gaps, setGaps] = useSaved<Gaps>("collection-gaps", GAPS)
  const [editing, setEditing] = useState<Polish | null>(null)
  const [adding, setAdding] = useState<ShopProduct | "new" | null>(null)
  const [scanning, setScanning] = useState(false)
  const { locked } = useAuth()
  // the other filters are about polishes that are owned
  const canShowGaps = sort === "rainbow" && show === "all"

  const { owned, missing } = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matches = (finishes: string[], texts: string[]) =>
      (finish === "all" || finishes.includes(finish)) && (!q || texts.some((t) => t.toLowerCase().includes(q)))
    return {
      owned: data.polishes
        .filter(
          (p) =>
            MATCHES[show](p) &&
            matches(p.finishes, [p.name, p.type, ...(p.product?.collections ?? []), ...(p.product?.colors ?? [])]),
        )
        .sort(COMPARE[sort]),
      missing:
        canShowGaps && gaps !== "none"
          ? data.shop.filter(
              (p) =>
                p.kind === "polish" &&
                !p.owned &&
                p.listed &&
                (gaps === "all" || p.available) &&
                matches(p.finishes, [p.title, ...p.finishes, ...p.collections, ...p.colors]),
            )
          : [],
    }
  }, [data, query, show, finish, sort, gaps, canShowGaps])

  const cards = [
    ...owned.map((p) => ({
      key: `owned-${p.id}`,
      color: p.color,
      card: <OwnedCard key={`owned-${p.id}`} polish={p} onEdit={locked ? undefined : () => setEditing(p)} />,
    })),
    ...missing.map((p) => ({
      key: `missing-${p.id}`,
      color: p.color,
      card: <MissingCard key={`missing-${p.id}`} product={p} onAdd={locked ? undefined : () => setAdding(p)} />,
    })),
  ]
  if (missing.length) cards.sort((a, b) => compareRainbow(a.color, b.color))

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
        <Picker label="Sort" value={sort} onChange={setSort} options={SORT} />
        {canShowGaps && <Picker label="Missing polishes" value={gaps} onChange={setGaps} options={GAPS} />}
      </div>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {plural(owned.length, "polish", "polishes")}
          {missing.length > 0 && `, ${missing.length} missing`}
        </p>
        {!locked && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setScanning(true)}>
              <ScanBarcode /> Scan
            </Button>
            <Button onClick={() => setAdding("new")}>
              <Plus /> Add polish
            </Button>
          </div>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6">{cards.map((c) => c.card)}</ul>
      {editing && <ItemDialog kind="polishes" item={editing} shop={data.shop} onClose={() => setEditing(null)} />}
      {adding && (
        <ItemDialog kind="polishes" product={adding === "new" ? undefined : adding} shop={data.shop} onClose={() => setAdding(null)} />
      )}
      {scanning && <ScanDialog data={data} onClose={() => setScanning(false)} />}
    </div>
  )
}

const CARD = "relative flex flex-col items-center gap-3 rounded-xl border p-4 text-center text-sm"

function StoreButton({ url, name }: { url: string; name: string }) {
  return (
    <Button variant="ghost" size="icon" className="absolute top-1.5 left-1.5" asChild>
      <a href={url} target="_blank" rel="noreferrer" aria-label={`Open ${name} in Mooncat’s store`} title="Open in Mooncat’s store">
        <ExternalLink />
      </a>
    </Button>
  )
}

function OwnedCard({ polish: p, onEdit }: { polish: Polish; onEdit?: () => void }) {
  const { save } = useItems()
  return (
    <li className={`${CARD} bg-card`}>
      {p.product && <StoreButton url={p.product.url} name={p.name} />}
      {onEdit && (
        <Button variant="ghost" size="icon" className="absolute top-1.5 right-1.5" aria-label={`Edit ${p.name}`} onClick={onEdit}>
          <Pencil />
        </Button>
      )}
      <PolishImageWithColor swatch={p.swatch} photo={p.product?.image} color={p.color} className="max-w-36" />
      <div className="flex w-full flex-1 flex-col items-center gap-1">
        <StoreLink url={p.product?.url} className="font-medium">
          {p.name}
        </StoreLink>
        <span className="text-xs text-muted-foreground">{p.type}</span>
      </div>
      <Stars rating={p.rating} onRate={onEdit && ((rating) => save.mutate({ id: p.id, kind: "polishes", fields: { rating } }))} />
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
  )
}

function MissingCard({ product: p, onAdd }: { product: ShopProduct; onAdd?: () => void }) {
  return (
    <li className={`${CARD} border-2 border-dashed`}>
      <StoreButton url={p.url} name={p.title} />
      <PolishImageWithColor photo={p.image} color={p.color} className="max-w-36" imageClassName="opacity-60" />
      <div className="flex w-full flex-1 flex-col items-center gap-1">
        <StoreLink url={p.url} className="font-medium">
          {p.title}
        </StoreLink>
        <span className="text-xs text-muted-foreground">{p.finishes.join(", ")}</span>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <Badge variant="outline">Missing</Badge>
        <span className="tabular-nums">{formatMoney(p.price)}</span>
        <StockBadge product={p} />
      </div>
      <div className="flex">
        <WishButton product={p} />
        {onAdd && (
          <Button variant="ghost" size="icon" aria-label={`Add ${p.title} to the collection`} title="Add to the collection" onClick={onAdd}>
            <Plus />
          </Button>
        )}
      </div>
    </li>
  )
}
