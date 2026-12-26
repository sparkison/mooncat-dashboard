import { Badge } from "@/components/ui/badge"
import type { Product } from "@/lib/api"

export function StockBadge({ product: p }: { product: Product }) {
  if (p.retired) return <Badge variant="outline">Retired</Badge>
  if (!p.available || !p.listed) return <Badge variant="outline">Sold out</Badge>
  if (p.no_restock) return <Badge variant="destructive">Last chance</Badge>
  if (p.low_stock) return <Badge variant="secondary">Low stock</Badge>
  return null
}
