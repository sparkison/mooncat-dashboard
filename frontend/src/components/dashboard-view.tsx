import { ArrowUpRight, Check, ChevronDown, CircleDollarSign, Gift, Heart, Hourglass, PiggyBank, Sparkles } from "lucide-react"
import { useMemo, useState } from "react"

import { PointsCard } from "@/components/points-card"
import { PolishImage } from "@/components/polish-image"
import { SpendingToggle } from "@/components/spending"
import { Stat } from "@/components/stat"
import { StoreLink } from "@/components/store-link"
import { StockBadge } from "@/components/stock-badge"
import { StoreTile } from "@/components/store-tile"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { WishButton } from "@/components/wish-button"
import type { CollectionProgress, Money, Overview, ShopProduct, StoreEvent } from "@/lib/api"
import { formatMoney, formatRelative, plural, spending } from "@/lib/format"
import { cn } from "@/lib/utils"

const RECENT = 12
const SETS_SHOWN = 8
const STORE_SHOWN = 6

export function DashboardView({ data, onNavigate }: { data: Overview; onNavigate: (tab: "collection" | "shop") => void }) {
  const { polishes, money, shop } = data
  const [shown, setShown] = useState(false)
  const singles = shop.filter((p) => p.kind === "polish" && p.listed)
  const ownedInStore = singles.filter((p) => p.owned).length
  const rated = polishes.filter((p) => p.rating != null)
  const recent = polishes.slice(-RECENT).reverse()

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          icon={Sparkles}
          label="Polishes"
          value={String(polishes.length)}
          detail={
            singles.length
              ? `${Math.round((ownedInStore / singles.length) * 100)}% of the ${singles.length} Mooncat lists`
              : "Waiting for the store catalog"
          }
        />
        <Stat
          icon={CircleDollarSign}
          label="Spent"
          value={spending(shown, money.spent)}
          detail={`${spending(shown, money.average)} a bottle on average`}
          action={<SpendingToggle shown={shown} onChange={setShown} />}
        />
        <Stat
          icon={PiggyBank}
          label="Saved"
          value={formatMoney(money.discounts + money.bonus_value)}
          detail={
            money.retail
              ? `${Math.round(((money.discounts + money.bonus_value) / money.retail) * 100)}% off full price`
              : "Nothing yet"
          }
        />
        <Stat
          icon={Gift}
          label="Bonuses"
          value={plural(money.bonus_count, "free polish", "free polishes")}
          detail={`Worth ${formatMoney(money.bonus_value)}`}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Latest additions</CardTitle>
          <CardDescription>
            {polishes.length - rated.length > 0
              ? `${plural(polishes.length - rated.length, "polish", "polishes")} still to rate`
              : "Everything is rated"}
          </CardDescription>
          <CardAction>
            <Button variant="ghost" size="sm" onClick={() => onNavigate("collection")}>
              See all <ArrowUpRight />
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <ul className="grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-12">
            {recent.map((p) => (
              <li key={p.id} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
                <StoreLink url={p.product?.url} className="flex w-full flex-col items-center gap-1.5">
                  <PolishImage swatch={p.swatch} photo={p.product?.image} className="w-full max-w-24" />
                  <span className="line-clamp-2 text-xs">{p.name}</span>
                </StoreLink>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <PointsCard data={data} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <MoneyCard money={money} shown={shown} onShow={setShown} />
          <FinishCard finishes={data.finishes} />
        </div>
        <SetsCard data={data} />
      </div>

      <StoreCard shop={shop} events={data.events} onMore={() => onNavigate("shop")} />
    </div>
  )
}

function MoneyCard({ money, shown, onShow }: { money: Money; shown: boolean; onShow: (shown: boolean) => void }) {
  const parts = [
    { label: "Paid", value: money.spent, color: "bg-chart-1" },
    { label: "Discounts", value: money.discounts, color: "bg-chart-4" },
    { label: "Free polishes", value: money.bonus_value, color: "bg-chart-2" },
  ]
  return (
    <Card>
      <CardHeader>
        <CardTitle>Where the {shown ? formatMoney(money.retail) : "money"} went</CardTitle>
        <CardDescription>Full price of everything in the collection</CardDescription>
        <CardAction>
          <SpendingToggle shown={shown} onChange={onShow} />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex h-2 gap-0.5" aria-hidden>
          {parts.map((p) => p.value > 0 && (
            <div key={p.label} className={`${p.color} first:rounded-l-full last:rounded-r-full`} style={{ flexGrow: p.value, flexBasis: 0 }} />
          ))}
        </div>
        <dl className="flex flex-col gap-1.5">
          {parts.map((p) => (
            <div key={p.label} className="flex items-center gap-2">
              <span className={`size-2.5 rounded-full ${p.color}`} />
              <dt className="flex-1">{p.label}</dt>
              <dd className="tabular-nums">{spending(shown, p.value)}</dd>
              <dd className="w-10 text-right text-muted-foreground tabular-nums">
                {money.retail ? Math.round((p.value / money.retail) * 100) : 0}%
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}

function FinishCard({ finishes }: { finishes: Overview["finishes"] }) {
  const max = finishes[0]?.count ?? 1
  return (
    <Card>
      <CardHeader>
        <CardTitle>Favorite finishes</CardTitle>
        <CardDescription>A polish counts once for each finish it has</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-2">
          {finishes.map((f) => (
            <li key={f.finish} className="grid grid-cols-[8rem_1fr] items-center gap-3">
              <span className="truncate">{f.finish}</span>
              <span className="flex items-center gap-2">
                <span className="h-3 rounded-r-sm bg-chart-1" style={{ width: `${(f.count / max) * 88}%` }} />
                <span className="tabular-nums">{f.count}</span>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function SetsCard({ data }: { data: Overview }) {
  const { collections } = data
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const complete = collections.filter((c) => c.owned === c.total)
  const started = collections.filter((c) => c.owned > 0 && c.owned < c.total)
  const openComplete = complete.find((c) => c.name === open)
  const toggle = (name: string) => ({
    type: "button" as const,
    "aria-expanded": open === name,
    onClick: () => setOpen(open === name ? null : name),
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle>Mooncat sets</CardTitle>
        <CardDescription>
          {complete.length} complete, {started.length} started. Select one to see what’s missing.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {complete.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {complete.map((c) => (
              <li key={c.name}>
                <button
                  {...toggle(c.name)}
                  className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <Check className="size-3.5" /> {c.name} · all {c.total}
                  <Chevron open={open === c.name} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {openComplete && <SetDetail set={openComplete} data={data} />}
        <ul className="flex flex-col gap-1.5">
          {started.slice(0, all ? undefined : SETS_SHOWN).map((c) => {
            const buyable = c.missing.filter((p) => p.available).length
            return (
              <li key={c.name}>
                <button
                  {...toggle(c.name)}
                  className="-mx-2 flex w-[calc(100%+1rem)] flex-col gap-1.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="flex w-full items-center gap-2">
                    <span className="min-w-0 flex-1 font-medium">{c.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {c.owned} of {c.total} · {buyable ? `${buyable} of the rest in stock` : "rest sold out"}
                    </span>
                    <Chevron open={open === c.name} />
                  </span>
                  <span className="block h-2 w-full overflow-hidden rounded-full bg-primary/20">
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${(c.owned / c.total) * 100}%` }} />
                  </span>
                </button>
                {open === c.name && <SetDetail set={c} data={data} />}
              </li>
            )
          })}
        </ul>
        {started.length > SETS_SHOWN && (
          <Button variant="ghost" size="sm" className="self-center" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${started.length}`}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function Chevron({ open }: { open: boolean }) {
  return <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
}

/** What's missing from a set (in stock first), then what's owned. */
function SetDetail({ set, data }: { set: CollectionProgress; data: Overview }) {
  const missing = set.missing.flatMap((m) => data.shop.find((p) => p.id === m.id) ?? [])
  const owned = data.shop.filter((p) => p.kind === "polish" && p.owned && p.collections.includes(set.name))
  const swatches = new Map(data.polishes.map((p) => [p.product?.id, p.swatch]))
  return (
    <div className="flex flex-col gap-4 py-3">
      {missing.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">Missing ({missing.length})</h3>
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {missing.map((p) => <StoreRow key={p.id} product={p} />)}
          </div>
        </section>
      )}
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">In the collection ({owned.length})</h3>
        <ul className="grid grid-cols-4 gap-3 sm:grid-cols-6">
          {owned.map((p) => (
            <li key={p.id} className="min-w-0 text-center">
              <StoreLink url={p.url} className="flex flex-col items-center gap-1.5">
                <PolishImage swatch={swatches.get(p.id)} photo={p.image} className="w-full max-w-16" />
                <span className="line-clamp-2 text-xs">{p.title}</span>
              </StoreLink>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

/** A polish to buy: photo, price, stock and wishlist heart. */
function StoreRow({ product: p }: { product: ShopProduct }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <PolishImage photo={p.image} className="size-10" />
      <div className="min-w-0 flex-1">
        <a href={p.url} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">
          {p.title}
        </a>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {formatMoney(p.price)} <StockBadge product={p} />
        </span>
      </div>
      <WishButton product={p} />
    </div>
  )
}

const EVENT_LABEL: Record<StoreEvent["type"], string> = {
  new: "New",
  restocked: "Back in stock",
  sold_out: "Sold out",
  price: "Price change",
}

function StoreCard({ shop, events, onMore }: { shop: ShopProduct[]; events: StoreEvent[]; onMore: () => void }) {
  const lists = useMemo(() => {
    const open = shop.filter((p) => p.kind === "polish" && p.available && p.listed && !p.owned)
    const wished = shop.filter((p) => p.wished && !p.owned)
    return [
      { title: "Wishlist", icon: Heart, note: "Saved for later", items: wished, empty: "Tap a heart on any polish to save it here." },
      {
        title: "Last chance",
        icon: Hourglass,
        note: "In stock, but Mooncat won’t restock them",
        items: open.filter((p) => p.no_restock),
        empty: "Nothing about to disappear.",
      },
      {
        title: "Newest you don’t own",
        icon: Sparkles,
        note: "The latest releases in stock",
        items: [...open].sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? "")),
        empty: "You have every new release.",
      },
    ]
  }, [shop])
  const byId = new Map(shop.map((p) => [p.id, p]))

  return (
    <Card>
      <CardHeader>
        <CardTitle>At the store</CardTitle>
        <CardAction>
          <Button variant="ghost" size="sm" onClick={onMore}>
            Browse the shop <ArrowUpRight />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-3">
        {lists.map((l) => (
          <section key={l.title} className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <l.icon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-medium">{l.title}</h3>
                <p className="truncate text-xs text-muted-foreground">{l.note}</p>
              </div>
              {l.items.length > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums">{l.items.length}</span>
              )}
            </div>
            {l.items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-6 text-center text-muted-foreground">
                <l.icon className="size-6" />
                <p>{l.empty}</p>
                {l.icon === Heart && (
                  <Button variant="outline" size="sm" onClick={onMore}>
                    Find something to love
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
                {l.items.slice(0, STORE_SHOWN).map((p) => (
                  <StoreTile key={p.id} product={p} badge={l.icon !== Hourglass} />
                ))}
              </div>
            )}
          </section>
        ))}
      </CardContent>
      {events.length > 0 && (
        <CardContent className="flex flex-col gap-2 border-t pt-4">
          <h3 className="font-medium">Recent changes</h3>
          {events.slice(0, 8).map((e) => (
            <div key={e.id} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">
                <span className="text-muted-foreground">{EVENT_LABEL[e.type]}:</span> {byId.get(e.product_id)?.title ?? "A store item"}
                {e.type === "price" && ` (${formatMoney(e.old_price ?? 0)} → ${formatMoney(e.new_price ?? 0)})`}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(e.at)}</span>
            </div>
          ))}
        </CardContent>
      )}
    </Card>
  )
}
