import { PolishImage } from "@/components/polish-image"
import { StockBadge } from "@/components/stock-badge"
import { WishButton } from "@/components/wish-button"
import type { ShopProduct } from "@/lib/api"
import { formatMoney } from "@/lib/format"
import { cn } from "@/lib/utils"

/** A photo-led store polish: the whole tile opens Mooncat's page, the heart sits on the photo. */
export function StoreTile({ product: p, badge = true }: { product: ShopProduct; badge?: boolean }) {
  const gone = !p.available || !p.listed
  return (
    <div className="group/tile relative min-w-0">
      <a
        href={p.url}
        target="_blank"
        rel="noreferrer"
        className="flex flex-col gap-1.5 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="relative block overflow-hidden rounded-xl ring-1 ring-foreground/10 transition-shadow group-hover/tile:ring-2 group-hover/tile:ring-primary">
          <PolishImage
            photo={p.image}
            color={p.color}
            className={cn(
              "block w-full rounded-none transition-transform duration-300 group-hover/tile:scale-105 motion-reduce:transform-none",
              gone && "opacity-50 grayscale",
            )}
          />
          {badge && (
            <span className="absolute bottom-1.5 left-1.5 flex rounded-full bg-card">
              <StockBadge product={p} />
            </span>
          )}
        </span>
        <span className="flex flex-col px-0.5">
          <span className="truncate font-medium transition-colors group-hover/tile:text-primary" title={p.title}>
            {p.title}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">{formatMoney(p.price)}</span>
        </span>
      </a>
      <WishButton product={p} className="absolute top-1.5 right-1.5 rounded-full lg:size-7 bg-card/80 backdrop-blur-sm hover:bg-card dark:hover:bg-card" />
    </div>
  )
}
