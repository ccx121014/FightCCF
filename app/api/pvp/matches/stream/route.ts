import { and, asc, eq, gt, sql } from 'drizzle-orm'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { pvpActions, pvpMatches } from '@/lib/db/schema'

export const dynamic = 'force-dynamic'

const ACTION_POLL_MS = 150
const SNAPSHOT_MAX_IDLE_MS = 1000

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  const userId = session?.user?.id
  const matchId = new URL(request.url).searchParams.get('matchId')
  if (!userId || !matchId) return new Response('未授权或缺少对局 ID', { status: 401 })

  const [ownedMatch] = await db
    .select({ id: pvpMatches.id })
    .from(pvpMatches)
    .where(and(eq(pvpMatches.id, matchId), sql`(${pvpMatches.playerOneId} = ${userId} OR ${pvpMatches.playerTwoId} = ${userId})`))
    .limit(1)
  if (!ownedMatch) return new Response('对局不存在', { status: 404 })

  const encoder = new TextEncoder()
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastSeq = Number(new URL(request.url).searchParams.get('after') ?? 0)
  let lastUpdated = -1
  let lastSnapshotAt = 0

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, payload: unknown) => {
        if (closed) return
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`))
      }
      const stop = () => {
        closed = true
        if (timer) clearTimeout(timer)
      }
      const poll = async () => {
        if (closed) return
        try {
          const fresh = await db
            .select()
            .from(pvpActions)
            .where(and(eq(pvpActions.matchId, matchId), gt(pvpActions.seq, lastSeq)))
            .orderBy(asc(pvpActions.seq))
          if (fresh.length) {
            lastSeq = fresh[fresh.length - 1].seq
            send('actions', fresh)
          }
          const [current] = await db.select().from(pvpMatches).where(eq(pvpMatches.id, matchId)).limit(1)
          const updatedAt = current ? new Date(current.updatedAt).getTime() : 0
          const now = Date.now()
          if (updatedAt !== lastUpdated || now - lastSnapshotAt >= SNAPSHOT_MAX_IDLE_MS) {
            lastUpdated = updatedAt
            lastSnapshotAt = now
            send('snapshot', { match: current, serverTime: now })
          }
          if (current?.status === 'finished') {
            send('finished', { match: current })
            stop()
            try { controller.close() } catch { /* already closed */ }
            return
          }
        } catch {
          send('error', { message: '实时快照暂时不可用' })
        }
        if (!closed) timer = setTimeout(poll, ACTION_POLL_MS)
      }
      request.signal.addEventListener('abort', () => {
        stop()
        try { controller.close() } catch { /* already closed */ }
      })
      send('ready', { matchId })
      void poll()
    },
    cancel() {
      closed = true
      if (timer) clearTimeout(timer)
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
