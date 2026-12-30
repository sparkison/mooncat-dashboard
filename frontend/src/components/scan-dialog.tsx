import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Camera, Loader2, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { PolishImage } from "@/components/polish-image"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, type Overview, type ShopProduct } from "@/lib/api"
import { formatMoney, plural } from "@/lib/format"
import type { Label as BoxLabel } from "@/lib/scan"

type Row = { key: string; code: string | null; product: ShopProduct | null; typed: string; add: boolean }

// Browsers only allow a live camera on HTTPS or localhost. Elsewhere, take a photo with the camera app.
const canStream = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia
/** Scans one box after another (or several in a photo), then adds them all at once. */
export function ScanDialog({ data, onClose }: { data: Overview; onClose: () => void }) {
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [live, setLive] = useState(canStream)
  const [busy, setBusy] = useState(false)
  const [percent, setPercent] = useState("")
  const products = data.shop.filter((p) => p.kind !== "set")

  useEffect(() => {
    void import("@/lib/ocr").then((m) => m.warmUp())
  }, [])

  // The camera loop runs between renders, so it needs the newest rows without waiting for one.
  const latest = useRef(rows)
  const change = (fn: (all: Row[]) => Row[]) => {
    latest.current = fn(latest.current)
    setRows(latest.current)
  }
  const update = (key: string, fields: Partial<Row>) =>
    change((all) => all.map((r) => (r.key === key ? { ...r, ...fields } : r)))
  const identified = (product: ShopProduct | null) => ({
    product,
    typed: product?.title ?? "",
    add: !!product && !product.owned,
  })
  const known = (code: string | null) => {
    const id = code && data.barcodes[code]
    return products.find((p) => p.id === id) ?? null
  }

  const dismissed = useRef(new Set<string>())
  /** The newest box whose name hasn't been read or typed yet. */
  const unnamed = () => latest.current.find((r) => !r.product && !r.typed)

  const addRow = (key: string, code: string | null, product: ShopProduct | null) => {
    if (dismissed.current.has(key) || latest.current.some((r) => r.key === key)) return
    change((all) => [{ key, code, ...identified(product) }, ...all])
  }
  const name = async (key: string, label: BoxLabel) => {
    const found = await label.findName(products).catch(() => null)
    const row = latest.current.find((r) => r.key === key)
    if (found && row && !row.product && !row.typed) update(key, identified(found))
  }

  // A barcode registers at once. Its name may be in the same frame, or in a later one: people hold the
  // barcode close first, which leaves the name out of view.
  const onFrame = async (labels: BoxLabel[], frame: () => BoxLabel) => {
    for (const { code } of labels) addRow(code!, code, known(code))
    const waiting = unnamed()
    if (!waiting) return
    const own = labels.find((l) => l.code === waiting.code)
    if (own) await name(waiting.key, own)
    else if (labels.length === 0) await name(waiting.key, frame())
  }

  const discard = (key: string) => {
    dismissed.current.add(key)
    change((all) => all.filter((r) => r.key !== key))
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const { scanFile } = await import("@/lib/scan")
      for (const label of await scanFile(file)) {
        // a photo of just the name completes the box scanned before it
        const key = label.code ?? unnamed()?.key ?? `photo-${Date.now()}`
        addRow(key, label.code, known(label.code))
        await name(key, label)
      }
    } catch (e) {
      toast.error(`Couldn’t read the photo: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const chosen = rows.filter((r) => r.add && r.product)
  const learned = rows.filter((r) => r.code && r.product && data.barcodes[r.code] !== r.product.id)
  const save = useMutation({
    mutationFn: async () => {
      for (const r of learned) await api.rememberBarcode(r.code!, r.product!.id)
      for (const r of chosen) {
        const p = r.product!
        const discount = Math.round(p.price * Math.min(Number(percent) || 0, 100)) / 100
        await api.addItem("polishes", { name: p.title, type: p.finishes.join(" "), price: p.price, discount })
        // so a retry after an error doesn't add it twice
        change((all) => all.filter((x) => x.key !== r.key))
      }
      return chosen.length
    },
    onSuccess: (n) => {
      toast.success(n ? `Added ${plural(n, "polish", "polishes")}` : "Barcodes remembered")
      onClose()
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["overview"] }),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Scan boxes</DialogTitle>
          <DialogDescription>
            Show the barcode. If it’s a new one, show the name printed above it too. Several boxes can go one after another, or in one photo.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {live && <LiveScanner onFrame={onFrame} onError={() => setLive(false)} />}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            aria-label="Photo of the box"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <Button variant={live ? "ghost" : "default"} disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? <Loader2 className="animate-spin" /> : <Camera />} {live ? "Use a photo instead" : "Take or choose a photo"}
          </Button>

          {rows.length > 0 && (
            <ul className="flex flex-col divide-y">
              {rows.map((r) => (
                <li key={r.key} className="flex items-center gap-3 py-2.5">
                  <PolishImage photo={r.product?.image} className="size-12" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <Input
                      list="scan-names"
                      aria-label="Polish name"
                      placeholder="Name"
                      value={r.typed}
                      onChange={(e) => {
                        const typed = e.target.value
                        const match = products.find((p) => p.title.toLowerCase() === typed.trim().toLowerCase())
                        update(r.key, { ...identified(match ?? null), typed })
                      }}
                    />
                    {r.product && (
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {formatMoney(r.product.price)}
                        {r.product.owned && <Badge variant="secondary">Already in the collection</Badge>}
                      </span>
                    )}
                    {!r.product && !r.typed && (
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {live || busy ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" /> {r.code ? "This barcode is new. Now show the name, or type it." : "Reading the name…"}
                          </>
                        ) : (
                          "Couldn’t read the name. Type it, or take a photo of it."
                        )}
                      </span>
                    )}
                  </div>
                  {r.product && (
                    <label className="flex items-center gap-1.5 text-sm">
                      <input type="checkbox" className="size-4 accent-primary" checked={r.add} onChange={(e) => update(r.key, { add: e.target.checked })} />
                      Add
                    </label>
                  )}
                  <Button variant="ghost" size="icon" aria-label="Discard this scan" onClick={() => discard(r.key)}>
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <datalist id="scan-names">
            {products.map((p) => (
              <option key={p.id} value={p.title} />
            ))}
          </datalist>
        </DialogBody>
        {rows.some((r) => r.product) && (
          <DialogFooter className="flex-row items-end justify-between sm:justify-between">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="scan-discount">Discount on these (%)</Label>
              <Input id="scan-discount" type="number" inputMode="decimal" min={0} max={100} placeholder="0" className="w-28" value={percent} onChange={(e) => setPercent(e.target.value)} />
            </div>
            <Button disabled={save.isPending || !(chosen.length || learned.length)} onClick={() => save.mutate()}>
              {save.isPending && <Loader2 className="animate-spin" />}
              {chosen.length ? `Add ${plural(chosen.length, "polish", "polishes")}` : learned.length ? "Remember barcodes" : "Nothing to add"}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}

function LiveScanner({
  onFrame,
  onError,
}: {
  /** barcodes in view, and a way to read the whole frame */
  onFrame: (labels: BoxLabel[], frame: () => BoxLabel) => Promise<void>
  onError: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const handlers = useRef({ onFrame, onError })
  useEffect(() => {
    handlers.current = { onFrame, onError }
  })

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: number | undefined
    let stopped = false

    void (async () => {
      try {
        const [{ scanVideo, videoFrame }, media] = await Promise.all([
          import("@/lib/scan"),
          // high resolution, so the printed name is readable too
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
            audio: false,
          }),
        ])
        stream = media
        const video = videoRef.current
        if (stopped || !video) return media.getTracks().forEach((t) => t.stop())
        video.srcObject = media
        await video.play()
        const tick = async () => {
          if (stopped) return
          try {
            await handlers.current.onFrame(await scanVideo(video), () => videoFrame(video))
          } catch (e) {
            console.warn("[scan]", e) // one bad frame; the next may be fine
          }
          if (!stopped) timer = window.setTimeout(tick, 150)
        }
        void tick()
      } catch (e) {
        if (stopped) return
        const denied = e instanceof DOMException && e.name === "NotAllowedError"
        toast.error(denied ? "Camera access is blocked for this site. Allow it in the browser, or use a photo." : "The camera isn’t available. Use a photo instead.")
        handlers.current.onError()
      }
    })()

    return () => {
      stopped = true
      window.clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return <video ref={videoRef} muted playsInline className="aspect-video w-full rounded-lg bg-black object-contain" />
}
