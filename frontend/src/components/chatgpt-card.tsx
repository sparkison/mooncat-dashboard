import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { type FormEvent, useState } from "react"
import { toast } from "sonner"

import { USAGE_URL } from "@/components/ask-chatgpt"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useChatgpt } from "@/hooks/use-data"
import { api } from "@/lib/api"

export function ChatgptCard() {
  const qc = useQueryClient()
  const { data: chat } = useChatgpt()
  const [url, setUrl] = useState("")
  const [address, setAddress] = useState("")
  const [welcome, setWelcome] = useState(false)
  const onError = (e: Error) => toast.error(e.message)
  const onSettled = () => qc.invalidateQueries({ queryKey: ["chatgpt"] })

  const connect = useMutation({
    mutationFn: (other: boolean) => api.connectChatgpt(other),
    onSuccess: (r) => {
      setAddress("")
      finish.reset()
      setUrl(r.url)
    },
    onError,
  })
  const finish = useMutation({
    mutationFn: () => api.finishChatgpt(address),
    onSuccess: () => {
      setUrl("")
      setWelcome(true)
    },
    onSettled,
  })
  const disconnect = useMutation({
    mutationFn: api.disconnectChatgpt,
    onSuccess: (r) =>
      r.confirmed
        ? toast.success("ChatGPT disconnected")
        : toast.warning("Disconnected here, but OpenAI didn’t confirm it. Also disconnect Minecat in ChatGPT’s settings."),
    onError,
    onSettled,
  })
  if (!chat) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>ChatGPT</CardTitle>
        <CardDescription>
          {chat.connected
            ? "Suggests skittles and polishes to buy, on the Ideas tab."
            : "Get skittles and buying tips on the Ideas tab, with usage included in your ChatGPT plan."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {chat.needs_password ? (
          <p className="text-muted-foreground">
            Set <code>ADMIN_PASSWORD</code> on the server first. Without it, anyone on your network could use up the plan’s allowance.
          </p>
        ) : chat.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 break-words">
              Using ChatGPT plan{chat.email && ` · ${chat.email}`} ·{" "}
              <a href={USAGE_URL} target="_blank" rel="noreferrer" className="underline">
                Manage usage
              </a>
            </span>
            <Button variant="outline" size="sm" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
              Disconnect
            </Button>
          </div>
        ) : url ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault()
              finish.mutate()
            }}
          >
            <ol className="flex list-decimal flex-col gap-2 pl-5">
              <li>
                <a href={url} target="_blank" rel="noreferrer" className="font-medium underline">
                  Open ChatGPT’s sign-in page
                </a>
                , sign in, and allow Minecat to use your plan.
              </li>
              <li>You’ll end up on a page that can’t load. That’s expected. Copy its whole address from the address bar.</li>
              <li>Paste it here within 30 minutes. It only works once, so don’t share it anywhere else.</li>
            </ol>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="chatgpt-address">Address of that page</Label>
              <Input
                id="chatgpt-address"
                autoComplete="off"
                placeholder="http://127.0.0.1:18010/auth/callback?code=…"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
            {finish.error && (
              <p role="alert" className="text-destructive">
                {finish.error.message}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={!address.trim() || finish.isPending}>
                {finish.isPending && <Loader2 className="animate-spin" />} Connect
              </Button>
              {finish.error && (
                <Button type="button" variant="outline" disabled={connect.isPending} onClick={() => connect.mutate(false)}>
                  Start again
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={() => setUrl("")}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              className="bg-black text-white hover:bg-black/85 dark:border dark:border-white/25"
              disabled={connect.isPending}
              onClick={() => connect.mutate(false)}
            >
              Continue with ChatGPT
            </Button>
            {chat.email && (
              <Button variant="ghost" disabled={connect.isPending} onClick={() => connect.mutate(true)}>
                Use a different account
              </Button>
            )}
          </div>
        )}
      </CardContent>
      <Dialog open={welcome} onOpenChange={setWelcome}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>You’re using your ChatGPT plan</DialogTitle>
            <DialogDescription>
              Ideas you ask for in Minecat count toward your ChatGPT plan. You can set a limit for Minecat in{" "}
              <a href={USAGE_URL} target="_blank" rel="noreferrer" className="underline">
                ChatGPT’s settings
              </a>
              .
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setWelcome(false)}>Got it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
