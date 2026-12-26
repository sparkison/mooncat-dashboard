import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api, type ChatStatus, type Kind, type ItemFields, type Overview } from "@/lib/api"

export function useOverview() {
  return useQuery({ queryKey: ["overview"], queryFn: api.overview, refetchInterval: 300_000 })
}

export function useStatus() {
  return useQuery({ queryKey: ["status"], queryFn: api.status, refetchInterval: 60_000 })
}

/** Whether editing is password-protected, and whether this browser has unlocked it. */
export function useAuth() {
  const q = useQuery({ queryKey: ["auth"], queryFn: api.auth, staleTime: 60_000, refetchInterval: 300_000 })
  return { ...q, locked: !!q.data?.required && !q.data.authenticated, required: !!q.data?.required }
}

/** The ChatGPT connection. Checks often while an answer is on its way, then loads it. */
export function useChatgpt() {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ["chatgpt"],
    queryFn: async () => {
      const before = qc.getQueryData<ChatStatus>(["chatgpt"])
      const now = await api.chatgpt()
      if (before?.running && !now.running) await qc.invalidateQueries({ queryKey: ["overview"] })
      return now
    },
    refetchInterval: (q) => (q.state.data?.running ? 2_000 : false),
  })
}

export function useWish() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, wished }: { id: number; wished: boolean }) => api.setWish(id, wished),
    onMutate: ({ id, wished }) =>
      qc.setQueryData<Overview>(["overview"], (d) =>
        d && { ...d, shop: d.shop.map((p) => (p.id === id ? { ...p, wished } : p)) },
      ),
    onError: (e) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["overview"] }),
  })
}

export function useSkittles() {
  const qc = useQueryClient()
  const options = {
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["overview"] }),
  }
  return {
    save: useMutation({
      mutationFn: (s: { style: string; refs: string[]; name?: string }) => api.saveSkittle(s.style, s.refs, s.name),
      ...options,
    }),
    remove: useMutation({ mutationFn: (id: number) => api.removeSkittle(id), ...options }),
  }
}

/** Changes to the collection. Each one refreshes the data, and removing offers an undo. */
export function useItems() {
  const qc = useQueryClient()
  const onError = (e: Error) => toast.error(e.message)
  const onSettled = () => qc.invalidateQueries({ queryKey: ["overview"] })
  const restore = useMutation({ mutationFn: (id: number) => api.restoreItem(id), onError, onSettled })
  return {
    restore,
    save: useMutation({
      mutationFn: ({ id, kind, fields }: { id?: number; kind: Kind; fields: Partial<ItemFields> }) =>
        id == null ? api.addItem(kind, fields) : api.editItem(id, fields),
      onError,
      onSettled,
    }),
    reset: useMutation({ mutationFn: (id: number) => api.resetItem(id), onError, onSettled }),
    remove: useMutation({
      mutationFn: (item: { id: number; name: string }) => api.removeItem(item.id),
      onSuccess: (_, item) =>
        toast.success(`Removed ${item.name}`, { action: { label: "Undo", onClick: () => restore.mutate(item.id) } }),
      onError,
      onSettled,
    }),
  }
}
