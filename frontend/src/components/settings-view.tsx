import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ExternalLink, FileUp, Loader2, Lock } from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"

import { ChatgptCard } from "@/components/chatgpt-card"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { UnlockForm } from "@/components/unlock-form"
import { useAuth, useItems, useStatus } from "@/hooks/use-data"
import { api, type Overview, type SourceStatus } from "@/lib/api"
import { formatRelative } from "@/lib/format"

export function SettingsView({ data }: { data?: Overview }) {
  const { locked, required, isLoading } = useAuth()
  const { data: status } = useStatus()
  const qc = useQueryClient()
  const lock = useMutation({ mutationFn: api.lock, onSuccess: (s) => {
    if (s.private) qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" })
    qc.setQueryData(["auth"], s)
  } })

  if (isLoading) return null
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      {locked ? (
        <Card>
          <CardHeader>
            <CardTitle>Editing is locked</CardTitle>
            <CardDescription>Enter the password to make changes.</CardDescription>
          </CardHeader>
          <CardContent>
            <UnlockForm />
          </CardContent>
        </Card>
      ) : (
        <SheetCard />
      )}
      <Card>
        <CardHeader>
          <CardTitle>Updates</CardTitle>
          <CardDescription>
            The sheet is checked every hour and the store once a day. The refresh button at the top checks both now.
          </CardDescription>
          {required && !locked && (
            <CardAction>
              <Button variant="outline" size="sm" onClick={() => lock.mutate()}>
                <Lock /> Lock
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <SourceRow label="Google Sheet" source={status?.sheet} />
          <SourceRow label="Mooncat store" source={status?.store} calm={!status?.catalog_stale} />
          <div className="flex flex-wrap justify-between gap-x-3">
            <span className="font-medium">Barcodes and reviews</span>
            <span className="text-muted-foreground">
              {!status ? "" : status.details_left ? `Reading Mooncat’s pages, ${status.details_left} to go` : "Up to date"}
            </span>
          </div>
        </CardContent>
      </Card>
      {!locked && <ChatgptCard />}
      {!locked && <CatalogCard />}
      {!locked && !!data?.removed.length && <RemovedCard removed={data.removed} />}
      {!!data?.checks.length && (
        <Card>
          <CardHeader>
            <CardTitle>Worth a look</CardTitle>
            <CardDescription>
              Possible typos, to fix in the sheet or in the collection. Different spellings are matched anyway.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {data.checks.map((c) => (
                <li key={c.name + c.message} className="py-2 first:pt-0 last:pb-0">
                  <span className="font-medium">{c.name}</span>
                  <span className="block text-muted-foreground">{c.message}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function SourceRow({ label, source, calm }: { label: string; source?: SourceStatus; calm?: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-3">
      <span className="font-medium">{label}</span>
      <span className="text-muted-foreground">Updated {formatRelative(source?.last_sync)}</span>
      {source?.error && <span className={calm ? "w-full text-xs text-muted-foreground" : "w-full text-destructive"}>{source.error}</span>}
    </div>
  )
}

function RemovedCard({ removed }: { removed: Overview["removed"] }) {
  const { restore } = useItems()
  return (
    <Card>
      <CardHeader>
        <CardTitle>Removed items</CardTitle>
        <CardDescription>Hidden from the dashboard, even if they’re still in the sheet.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {removed.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <span className="font-medium">{i.name}</span>
              <Button variant="outline" size="sm" onClick={() => restore.mutate(i.id)}>
                Restore
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

const CATALOG_PAGES = [1, 2].map((n) => `https://www.mooncat.com/products.json?limit=250&page=${n}`)

function CatalogCard() {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const pages = await Promise.all(files.map(async (f) => JSON.parse(await f.text())))
      return api.uploadCatalog(pages.flatMap((p) => p.products ?? []))
    },
    onSuccess: (r) => {
      qc.invalidateQueries()
      toast.success(`Catalog updated: ${r.count} products`)
    },
    onError: (e) => toast.error(e instanceof SyntaxError ? "That file isn’t JSON" : e.message),
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle>Update the catalog by hand</CardTitle>
        <CardDescription>
          For when Mooncat’s store won’t answer the dashboard. Open{" "}
          {CATALOG_PAGES.map((url, i) => (
            <span key={url}>
              {i > 0 && " and "}
              <a href={url} target="_blank" rel="noreferrer" className="underline">
                page {i + 1}
              </a>
            </span>
          ))}
          , save both, then choose the two files together.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <input
          ref={input}
          type="file"
          multiple
          accept=".json,.txt,application/json"
          className="hidden"
          aria-label="Catalog files"
          onChange={(e) => {
            if (e.target.files?.length) upload.mutate([...e.target.files])
            e.target.value = ""
          }}
        />
        <Button variant="outline" disabled={upload.isPending} onClick={() => input.current?.click()}>
          {upload.isPending ? <Loader2 className="animate-spin" /> : <FileUp />} Choose files
        </Button>
      </CardContent>
    </Card>
  )
}

function SheetCard() {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ["sheet"], queryFn: api.sheet })
  const [draft, setDraft] = useState<string | null>(null)
  const url = draft ?? data?.url ?? ""
  const save = useMutation({
    mutationFn: () => api.saveSheet(url),
    onSuccess: (s) => {
      qc.invalidateQueries()
      setDraft(null)
      if (s.sheet.error) toast.error(s.sheet.error)
      else toast.success(s.sheet_connected ? "Sheet connected" : "Sheet disconnected. Its items stay here.")
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle>Google Sheet</CardTitle>
        <CardDescription>
          Read every hour and never modified. Changes made in the dashboard win over it. Share it as “anyone with the link can view”.
        </CardDescription>
        {data?.url && (
          <CardAction>
            <Button variant="outline" size="sm" asChild>
              <a href={data.url} target="_blank" rel="noreferrer">
                <ExternalLink /> Open
              </a>
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <Input aria-label="Sheet link" placeholder="https://docs.google.com/spreadsheets/d/…" value={url} onChange={(e) => setDraft(e.target.value)} />
          <Button type="submit" disabled={draft == null || save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
