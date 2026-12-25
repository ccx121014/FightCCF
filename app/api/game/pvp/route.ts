import { NextResponse } from 'next/server'
import { eq, sql } from 'drizzle-orm'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { battleRecords, gameProfiles, pvpRatings } from '@/lib/db/schema'

const SEASON = 'S1'

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: '请先登录' }, { status: 401 })

  const body = await request.json().catch(() => ({})) as { mode?: unknown; victory?: unknown; score?: unknown }
  const mode = body.mode === 'casual' ? 'casual' : 'ranked'
  const victory = body.victory === true
  const rawScore = typeof body.score === 'number' && Number.isFinite(body.score) ? body.score : 50
  const score = Math.max(0, Math.min(100, Math.round(rawScore)))
  const ratingChange = mode === 'casual' ? 0 : victory ? 18 + Math.round(score / 10) : -12
  const reward = victory ? 100 + Math.round(score * 2) : 25
  const xpGain = victory ? 100 : 25

  try {
    const next = await db.transaction(async (tx) => {
      const [profile] = await tx.select().from(gameProfiles).where(eq(gameProfiles.userId, userId)).limit(1).for('update')
      if (!profile) throw new Error('PROFILE_NOT_FOUND')
      if (profile.energy < 1) throw new Error('NO_ENERGY')
      const patch = { energy: profile.energy - 1, coins: profile.coins + reward, xp: profile.xp + xpGain, updatedAt: new Date() }
      await tx.update(gameProfiles).set(patch).where(eq(gameProfiles.id, profile.id))
      await tx.insert(battleRecords).values({ id: crypto.randomUUID(), userId, result: victory ? 'PVP_WIN' : 'PVP_LOSS', reward, score })
      if (mode === 'ranked') {
        await tx.insert(pvpRatings)
          .values({ userId, rating: Math.max(0, 1200 + ratingChange), wins: victory ? 1 : 0, losses: victory ? 0 : 1, season: SEASON, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: pvpRatings.userId,
            set: {
              rating: sql`greatest(0, ${pvpRatings.rating} + ${ratingChange})`,
              wins: sql`${pvpRatings.wins} + ${victory ? 1 : 0}`,
              losses: sql`${pvpRatings.losses} + ${victory ? 0 : 1}`,
              updatedAt: new Date(),
            },
          })
      }
      return patch
    })
    return NextResponse.json({ victory, score, ratingChange, reward, ...next })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (code === 'PROFILE_NOT_FOUND') return NextResponse.json({ error: '玩家档案尚未初始化' }, { status: 404 })
    if (code === 'NO_ENERGY') return NextResponse.json({ error: '体力不足' }, { status: 400 })
    console.error('[game/pvp] settle failed', error)
    return NextResponse.json({ error: '对局结果保存失败，请重试' }, { status: 500 })
  }
}
