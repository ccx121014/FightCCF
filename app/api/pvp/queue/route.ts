import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { cancelQueue, getOpponentInfo, getQueueState, joinQueue } from '@/lib/pvp/matchmaking'

export const dynamic = 'force-dynamic'

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user?.id ?? null
}

async function matchedPayload(match: Parameters<typeof getOpponentInfo>[0], userId: string) {
  const opponent = await getOpponentInfo(match, userId)
  return {
    status: 'matched' as const,
    match,
    opponent,
    myRole: match.playerOneId === userId ? 'one' as const : 'two' as const,
  }
}

export async function POST(request: Request) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  const body = (await request.json().catch(() => ({}))) as { mode?: unknown; characterId?: unknown }
  const mode = body.mode === 'casual' ? 'casual' : 'ranked'
  const characterId = typeof body.characterId === 'string' && body.characterId.trim() ? body.characterId.trim().slice(0, 64) : null

  try {
    const result = await joinQueue(userId, mode, characterId)
    if (result.matched) return NextResponse.json(await matchedPayload(result.match, userId))
    const state = await getQueueState(userId)
    return NextResponse.json({
      status: 'queued' as const,
      waitingCount: state.status === 'queued' ? state.waitingCount : 0,
    })
  } catch (error) {
    console.error('[pvp/queue] join failed', error)
    return NextResponse.json({ error: '匹配服务暂时不可用，请稍后重试' }, { status: 500 })
  }
}

export async function GET() {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  try {
    const state = await getQueueState(userId)
    if (state.status === 'matched') return NextResponse.json(await matchedPayload(state.match, userId))
    if (state.status === 'queued') return NextResponse.json({ status: 'queued' as const, waitingCount: state.waitingCount })
    return NextResponse.json({ status: 'idle' as const })
  } catch (error) {
    console.error('[pvp/queue] state failed', error)
    return NextResponse.json({ error: '匹配状态获取失败，请稍后重试' }, { status: 500 })
  }
}

export async function DELETE() {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  await cancelQueue(userId)
  return NextResponse.json({ status: 'idle' as const })
}
