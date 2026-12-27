import { Heart } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useAuth, useWish } from "@/hooks/use-data"
import type { ShopProduct } from "@/lib/api"
import { cn } from "@/lib/utils"

export function WishButton({ product: p, className }: { product: ShopProduct; className?: string }) {
  const wish = useWish()
  const { locked } = useAuth()
  return (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      aria-pressed={p.wished}
      aria-label={`${p.wished ? "Remove" : "Add"} ${p.title} ${p.wished ? "from" : "to"} the wishlist`}
      onClick={() => (locked ? (location.hash = "settings") : wish.mutate({ id: p.id, wished: !p.wished }))}
    >
      <Heart className={cn(p.wished && "fill-primary text-primary")} />
    </Button>
  )
}
