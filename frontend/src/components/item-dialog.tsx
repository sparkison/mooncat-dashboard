import { Loader2, RotateCcw, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { Stars } from "@/components/stars"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useItems } from "@/hooks/use-data"
import type { Item, ItemFields, Kind, ShopProduct } from "@/lib/api"
import { formatMoney } from "@/lib/format"

const NOUN: Record<Kind, string> = { polishes: "polish", stamping: "stamping polish", plates: "plate" }

/** Adds an item, or edits `item`. `product` prefills a new polish from the store. */
export function ItemDialog({
  kind,
  item,
  product,
  shop = [],
  onClose,
}: {
  kind: Kind
  item?: Item
  product?: ShopProduct
  shop?: ShopProduct[]
  onClose: () => void
}) {
  const { save, remove, reset } = useItems()
  const [name, setName] = useState(item?.name ?? product?.title ?? "")
  const [type, setType] = useState(item?.type ?? product?.finishes.join(" ") ?? "")
  const [price, setPrice] = useState(String(item?.price ?? product?.price ?? ""))
  const [discount, setDiscount] = useState(String(item?.discount || ""))
  const [rating, setRating] = useState(item?.rating ?? null)
  const [color, setColor] = useState(item?.color ?? null)
  const [number, setNumber] = useState(item?.number ?? "")

  const total = Math.max(Number(price) - Number(discount), 0)
  const priced = kind !== "plates"

  const pickName = (value: string) => {
    setName(value)
    const match = !item && shop.find((p) => p.title.toLowerCase() === value.trim().toLowerCase())
    if (match) {
      setPrice(String(match.price))
      setType((t) => t || match.finishes.join(" "))
    }
  }

  const submit = () => {
    const all: ItemFields = {
      name: name.trim(),
      type: type.trim(),
      price: Number(price),
      discount: Number(discount),
      rating,
      number: number.trim(),
      color,
    }
    const used: (keyof ItemFields)[] =
      kind === "plates" ? ["name", "number"] : kind === "stamping" ? ["name", "type", "price", "discount", "color"] : ["name", "type", "price", "discount", "rating", "color"]
    // when editing, send only what changed, so untouched fields keep following the sheet
    const fields = Object.fromEntries(used.filter((k) => (item ? all[k] !== item[k] : all[k] !== null)).map((k) => [k, all[k]]))
    if (item && Object.keys(fields).length === 0) return onClose()
    save.mutate(
      { id: item?.id, kind, fields },
      {
        onSuccess: () => {
          toast.success(item ? "Saved" : `Added ${all.name}`)
          onClose()
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item ? `Edit ${item.name}` : `Add a ${NOUN[kind]}`}</DialogTitle>
          <DialogDescription>
            {item?.from_sheet
              ? "Changes are kept here and win over the Google Sheet, which isn’t modified."
              : "Kept in the dashboard only. The Google Sheet isn’t modified."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <DialogBody>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="item-name">Name</Label>
              <Input id="item-name" required maxLength={200} autoComplete="off" list={kind === "polishes" ? "store-names" : undefined} value={name} onChange={(e) => pickName(e.target.value)} />
              {kind === "polishes" && (
                <datalist id="store-names">
                  {shop.filter((p) => p.kind !== "set").map((p) => (
                    <option key={p.id} value={p.title} />
                  ))}
                </datalist>
              )}
            </div>
            {kind === "plates" ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="item-number">Number</Label>
                <Input id="item-number" maxLength={200} value={number} onChange={(e) => setNumber(e.target.value)} />
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="item-type">Finish</Label>
                <Input id="item-type" maxLength={200} placeholder="Magnetic Multichrome" value={type} onChange={(e) => setType(e.target.value)} />
              </div>
            )}
            {priced && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="item-price">Full price ($)</Label>
                    <Input id="item-price" type="number" inputMode="decimal" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="item-discount">Discount ($)</Label>
                    <Input id="item-discount" type="number" inputMode="decimal" min={0} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span>
                    Paid <strong>{total ? formatMoney(total) : "nothing (free bonus)"}</strong>
                  </span>
                  {total > 0 && (
                    <Button type="button" variant="outline" size="sm" onClick={() => setDiscount(price)}>
                      It was free
                    </Button>
                  )}
                </div>
              </>
            )}
            {kind === "polishes" && (
              <div className="flex items-center justify-between">
                <span className="font-medium">Rating</span>
                <Stars rating={rating} onRate={setRating} />
              </div>
            )}
            {priced && (
              <div className="flex items-center justify-between">
                <Label htmlFor="item-color">
                  Color <span className="font-normal text-muted-foreground">{kind === "polishes" && (color ? "for the rainbow sort" : "found automatically if possible")}</span>
                </Label>
                <input id="item-color" type="color" className="h-8 w-14 cursor-pointer rounded-md border bg-transparent p-0.5" value={color ?? "#808080"} onChange={(e) => setColor(e.target.value)} />
              </div>
            )}
          </DialogBody>
          <DialogFooter className="flex-row flex-wrap items-center">
            {item && (
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  remove.mutate(item)
                  onClose()
                }}
              >
                <Trash2 /> Remove
              </Button>
            )}
            {item?.from_sheet && item.edited.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  reset.mutate(item.id)
                  onClose()
                }}
              >
                <RotateCcw /> Use the sheet’s values
              </Button>
            )}
            <Button type="submit" className="ml-auto" disabled={!name.trim() || save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />} {item ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
