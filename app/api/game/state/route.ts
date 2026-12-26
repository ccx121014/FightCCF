import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { GameError } from '@/lib/fightccf/game-state'
import { executeGameAction, loadGameSnapshot, type GameActionPayload, type SessionUser } from '@/lib/fightccf/game-store'

export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 4096

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('battle_result'),
    levelId: z.string().min(1).max(32),
    victory: z.boolean(),
    rating: z.enum(['S', 'A', 'B', 'C']),
    timeUsed: z.number().finite().min(0).max(3600),
    maxCombo: z.number().int().min(0).max(100000),
    totalDamage: z.number().finite().min(0).max(1_000_000_000),
  }),
  z.object({
    action: z.literal('gacha_pull'),
    poolId: z.enum(['standard', 'featured_sam', 'skin_pool']),
    count: z.union([z.literal(1), z.literal(10)]),
  }),
  z.object({ action: z.literal('select_character'), characterId: z.string().min(1).max(64) }),
  z.object({ action: z.literal('buy_product'), productId: z.string().min(1).max(64) }),
  z.object({ action: z.literal('claim_achievement'), achievementId: z.string().min(1).max(64) }),
  z.object({ action: z.literal('daily_check_in') }),
  z.object({ action: z.literal('claim_daily_mission'), missionId: z.string().min(1).max(64) }),
])

async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user ?? null
}

export async function GET() {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  try {
    return NextResponse.json(await loadGameSnapshot(user))
  } catch (error) {
    console.error('[game/state] load failed', error)
    return NextResponse.json({ error: '游戏进度暂时无法读取，请稍后重试' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 })

  const raw = await request.text().catch(() => '')
  if (!raw || raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: '请求参数无效' }, { status: 400 })
  }

  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: '请求参数无效' }, { status: 400 })
  }

  const parsed = actionSchema.safeParse(json)
  if (!parsed.success) return NextResponse.json({ error: '请求参数无效' }, { status: 400 })

  try {
    const { snapshot, result } = await executeGameAction(user, parsed.data as GameActionPayload)
    return NextResponse.json({ snapshot, result })
  } catch (error) {
    if (error instanceof GameError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: 400 })
    }
    console.error('[game/state] action failed', error)
    return NextResponse.json({ error: '进度保存失败，请稍后重试' }, { status: 500 })
  }
}
