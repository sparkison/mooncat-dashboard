import { useMutation, useQueryClient } from "@tanstack/react-query"
import { LayoutDashboard, Moon, Palette, RefreshCw, Settings, ShoppingBag, Sparkles, Stamp, Sun, TriangleAlert } from "lucide-react"
import { useTheme } from "next-themes"
import { Tabs as TabsPrimitive } from "radix-ui"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { CollectionView } from "@/components/collection-view"
import { DashboardView } from "@/components/dashboard-view"
import { Footer } from "@/components/footer"
import { IdeasView } from "@/components/ideas-view"
import { SettingsView } from "@/components/settings-view"
import { ShopView } from "@/components/shop-view"
import { StampingView } from "@/components/stamping-view"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { UnlockForm } from "@/components/unlock-form"
import { useAuth, useOverview, useStatus } from "@/hooks/use-data"
import { api } from "@/lib/api"
import { formatRelative } from "@/lib/format"
import { cn } from "@/lib/utils"

const TABS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "collection", label: "Collection", icon: Sparkles },
  { id: "shop", label: "Shop", icon: ShoppingBag },
  { id: "ideas", label: "Ideas", icon: Palette },
  { id: "stamping", label: "Stamping", icon: Stamp },
  { id: "settings", label: "Settings", icon: Settings },
] as const
type Tab = (typeof TABS)[number]["id"]

function readHash(): Tab {
  return TABS.find((t) => t.id === location.hash.slice(1))?.id ?? "dashboard"
}

function useHashTab(): [Tab, (t: Tab) => void] {
  const [tab, setTab] = useState<Tab>(readHash)
  useEffect(() => {
    const onHash = () => {
      setTab(readHash())
      window.scrollTo(0, 0)
    }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])
  return [tab, (t) => (location.hash = t)]
}

/** With PRIVATE on, nothing but the password prompt shows until it's unlocked. */
export default function App() {
  const { data: auth, error } = useAuth()
  if (error && !auth) {
    return <p className="p-20 text-center text-muted-foreground">Can’t reach the dashboard server: {error.message}</p>
  }
  if (!auth) return null
  if (auth.private && !auth.authenticated) return <LockScreen />
  return <Shell />
}

function LockScreen() {
  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="justify-items-center text-center">
          <img src="/favicon.svg" alt="" className="size-14" />
          <CardTitle>Minecat</CardTitle>
          <CardDescription>Enter the password to come in.</CardDescription>
        </CardHeader>
        <CardContent>
          <UnlockForm />
        </CardContent>
      </Card>
    </main>
  )
}

function Shell() {
  const [tab, setTab] = useHashTab()
  const { data, error } = useOverview()
  const { data: status } = useStatus()
  const { resolvedTheme, setTheme } = useTheme()
  // a missed store check is routine; only an old catalog deserves the warning
  const problem = status?.sheet.error ?? (status?.catalog_stale ? "Mooncat’s catalog hasn’t updated in over two weeks" : null)

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="min-h-svh gap-0">
      <header className="sticky top-0 z-20 border-b bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-4 px-4">
          <div className="flex flex-1">
            <a
              href="#dashboard"
              aria-label="Minecat: go to the dashboard"
              className="flex items-center gap-2 rounded-md font-semibold whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <img src="/favicon.svg" alt="" className="size-7" /> Minecat
            </a>
          </div>
          <TabsList className="hidden md:inline-flex max-lg:[&_svg]:hidden">
            {TABS.map(({ id, label, icon: Icon }) => (
              <TabsTrigger key={id} value={id}>
                <Icon /> {label}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="flex flex-1 items-center justify-end gap-1">
            {problem && (
              <Button variant="ghost" size="icon" aria-label={`Update problem: ${problem}`} title={problem} onClick={() => setTab("settings")}>
                <TriangleAlert className="text-destructive" />
              </Button>
            )}
            <RefreshButton syncing={!!status?.syncing} />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Switch between light and dark"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            >
              {resolvedTheme === "dark" ? <Sun /> : <Moon />}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-screen-2xl flex-1 px-3 py-4 sm:px-4 sm:py-6">
        <TabsContent value="settings">
          <SettingsView data={data} />
        </TabsContent>
        {tab !== "settings" &&
          (!data ? (
            error ? (
              <p className="py-20 text-center text-muted-foreground">Can’t reach the dashboard server: {error.message}</p>
            ) : (
              <Skeleton className="h-96 rounded-xl" />
            )
          ) : data.polishes.length === 0 && tab === "dashboard" ? (
            <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed p-12 text-center">
              <p className="text-muted-foreground">No polishes yet. Connect a Google Sheet, or add polishes by hand in Collection.</p>
              <Button onClick={() => setTab("settings")}>Connect the sheet</Button>
            </div>
          ) : (
            <>
              <TabsContent value="dashboard">
                <DashboardView data={data} onNavigate={setTab} />
              </TabsContent>
              <TabsContent value="collection">
                <CollectionView data={data} />
              </TabsContent>
              <TabsContent value="shop">
                <ShopView data={data} />
              </TabsContent>
              <TabsContent value="ideas">
                <IdeasView data={data} />
              </TabsContent>
              <TabsContent value="stamping">
                <StampingView data={data} />
              </TabsContent>
            </>
          ))}
      </main>
      {/* on phones, leave room for the bottom navigation */}
      <Footer className="mt-auto pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0" />

      <TabsPrimitive.List
        aria-label="Sections"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-6 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {TABS.map(({ id, label, icon: Icon }) => (
          <TabsPrimitive.Trigger
            key={id}
            value={id}
            className="flex flex-col items-center gap-1 py-2 text-[11px] font-medium max-[23rem]:text-[10px] text-muted-foreground transition-colors data-[state=active]:text-primary"
          >
            <span className="flex h-7 w-12 items-center justify-center rounded-full transition-colors [[data-state=active]_&]:bg-muted">
              <Icon className="size-5" />
            </span>
            {label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
    </Tabs>
  )
}

function RefreshButton({ syncing }: { syncing: boolean }) {
  const qc = useQueryClient()
  const refresh = useMutation({
    mutationFn: api.refresh,
    onSuccess: (r) => {
      qc.invalidateQueries()
      if (r.sheet.error) toast.error(r.sheet.error)
      else if (r.refreshed && r.store.error)
        toast.info(`The sheet is up to date. Mooncat isn’t answering, so its catalog is from ${formatRelative(r.store.last_sync)}.`)
      else if (r.refreshed) toast.success("Up to date")
      else toast.info(`Just refreshed. Try again in ${r.retry_in} s.`)
    },
    onError: (e) => toast.error(e.message),
  })
  const busy = refresh.isPending || syncing
  return (
    <Button variant="ghost" size="icon" aria-label="Refresh" disabled={busy} onClick={() => refresh.mutate()}>
      <RefreshCw className={cn(busy && "animate-spin")} />
    </Button>
  )
}
