import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Loader2, Sparkles } from "lucide-react"
import { type FormEvent, useState } from "react"
import { toast } from "sonner"

import { Picker } from "@/components/filters"
import { PolishImageWithColor } from "@/components/polish-image"
import { SaveButton, SkittleHand } from "@/components/skittle-hand"
import { StoreLink } from "@/components/store-link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { WishButton } from "@/components/wish-button"
import { useAuth, useChatgpt } from "@/hooks/use-data"
import { api, type Overview } from "@/lib/api"
import { formatMoney, formatRelative } from "@/lib/format"
import { allNails, byRef, nails, suggest } from "@/lib/skittles"

export const USAGE_URL = "https://chatgpt.com/settings/usage"

/** Asks ChatGPT, and shows its last answer. The answer stays visible without a connection. */
export function AskChatgpt({ data }: { data: Overview }) {
  const qc = useQueryClient()
  const { locked } = useAuth()
  const { data: chat } = useChatgpt()
  const [text, setText] = useState("")
  const [pool, setPool] = useState<"owned" | "buying">("owned")
  const ask = useMutation({
    mutationFn: (request: string) => {
      const buying = pool === "buying"
      const starters = suggest(nails(data), 10, { buying, seed: 1 + Math.floor(Math.random() * 1e6) })
      return api.askChatgpt({ request, buying, starters: starters.map((s) => s.nails.map((n) => n.ref)) })
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["chatgpt"] }),
  })
  const canAsk = !!chat?.connected && !locked
  const ideas = data.ideas
  if (!chat || (!canAsk && !ideas)) return null

  const everything = allNails(data)
  const busy = ask.isPending || chat.running
  const submit = (e: FormEvent) => {
    e.preventDefault()
    ask.mutate(text.trim())
  }
  const hands = (ideas?.skittles ?? []).flatMap((s) => {
    const five = byRef(everything, s.polishes)
    return five ? [{ ...s, nails: five }] : []
  })
  const buy = (ideas?.buy ?? []).flatMap((b) => {
    const product = data.shop.find((p) => `product:${p.id}` === b.polish && !p.owned)
    return product ? [{ ...b, product }] : []
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ideas from ChatGPT</CardTitle>
        {canAsk && (
          <CardDescription>
            Using ChatGPT plan ·{" "}
            <a href={USAGE_URL} target="_blank" rel="noreferrer" className="underline">
              Manage usage
            </a>
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {canAsk && (
          <form onSubmit={submit} className="flex flex-wrap gap-3">
            <Input
              className="min-w-56 flex-1"
              placeholder="An occasion, a mood, a color… or leave empty for a surprise"
              aria-label="What to ask for"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <Picker
              label="Polishes ChatGPT may use"
              value={pool}
              onChange={setPool}
              options={[
                ["owned", "Only owned"],
                ["buying", "Plus 1–2 to buy"],
              ]}
            />
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} {text.trim() ? "Ask ChatGPT" : "Surprise me"}
            </Button>
          </form>
        )}
        {busy && <p className="text-muted-foreground">ChatGPT is thinking. This can take a minute, and you can leave this page.</p>}
        {!busy && chat.error && (
          <p className="text-destructive">
            {chat.error.message}{" "}
            {chat.error.limit && (
              <a href={USAGE_URL} target="_blank" rel="noreferrer" className="underline">
                Manage usage
              </a>
            )}
          </p>
        )}
        {ideas && (
          <p className="-mb-3 text-xs text-muted-foreground">
            {ideas.request ? `“${ideas.request}”` : "Surprise"} · {formatRelative(ideas.at)}
          </p>
        )}
        {hands.length > 0 && (
          <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
            {hands.map((s) => (
              <SkittleHand
                key={s.polishes.join()}
                title={s.name}
                why={s.why}
                nails={s.nails}
                action={<SaveButton data={data} style="chatgpt" name={s.name} nails={s.nails} />}
              />
            ))}
          </div>
        )}
        {buy.length > 0 && (
          <section className="flex flex-col gap-3">
            <h3 className="font-medium">Worth buying</h3>
            <ul className="grid gap-4 md:grid-cols-2">
              {buy.map(({ product: p, why }) => (
                <li key={p.id} className="flex items-start gap-3">
                  <PolishImageWithColor photo={p.image} color={p.color} className="w-14 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <StoreLink url={p.url} className="font-medium">
                      {p.title}
                    </StoreLink>{" "}
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {p.available ? formatMoney(p.price) : "Sold out"}
                    </span>
                    <p className="text-sm text-muted-foreground">{why}</p>
                  </div>
                  <WishButton product={p} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </CardContent>
    </Card>
  )
}
