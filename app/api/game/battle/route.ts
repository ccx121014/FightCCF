import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { battleRecords, gameProfiles } from '@/lib/db/schema'

const RATINGS = new Set(['S', 'A', 'B', 'C', 'D'])

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user?.id ?? null
}

export async function POST(request: Request) {
  const userId = await getUserId()
  if (!userId) return NextResponse.json({ error: '请先登录后开始战斗' }, { status: 401 })

  const payload = await request.json().catch(() => ({})) as { victory?: unknown; rating?: unknown; score?: unknown }
  const victory = payload.victory === true
  const rawScore = typeof payload.score === 'number' && Number.isFinite(payload.score) ? payload.score : (victory ? 60 : 0)
  const score = Math.max(0, Math.min(100, Math.round(rawScore)))
  const rating = typeof payload.rating === 'string' && RATINGS.has(payload.rating) ? payload.rating : (victory ? 'B' : 'C')
  const reward = victory ? Math.round(120 + Math.min(180, score * 1.2)) : 30
  const xpGain = victory ? Math.round(80 + score * 0.7) : 20

  try {
    const next = await db.transaction(async (tx) => {
      const [profile] = await tx.select().from(gameProfiles).where(eq(gameProfiles.userId, userId)).limit(1).for('update')
      if (!profile) throw new Error('PROFILE_NOT_FOUND')
      if (profile.energy < 1) throw new Error('NO_ENERGY')
      const patch = { energy: profile.energy - 1, coins: profile.coins + reward, xp: profile.xp + xpGain, updatedAt: new Date() }
      await tx.update(gameProfiles).set(patch).where(eq(gameProfiles.id, profile.id))
      await tx.insert(battleRecords).values({ id: crypto.randomUUID(), userId, result: victory ? rating : 'C', reward, score })
      return patch
    })
    return NextResponse.json({ ...next, reward, xp: xpGain, rating, score, message: victory ? `战斗胜利，评级 ${rating}` : '战斗失败，获得参与奖励' })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (code === 'PROFILE_NOT_FOUND') return NextResponse.json({ error: '玩家档案尚未初始化' }, { status: 404 })
    if (code === 'NO_ENERGY') return NextResponse.json({ error: '体力不足，请稍后再来' }, { status: 400 })
    console.error('[battle] submit failed', error)
    return NextResponse.json({ error: '战斗结果保存失败，请重试' }, { status: 500 })
  }
}
