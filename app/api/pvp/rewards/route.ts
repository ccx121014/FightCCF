import { and, eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { pvpRatings, pvpSeasonRewards } from '@/lib/db/schema'

const SEASON = 'S1'

async function getUser() {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user ?? null
}

export async function GET() {
  const user = await getUser()
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  const [rating] = await db.select().from(pvpRatings).where(eq(pvpRatings.userId, user.id)).limit(1)
  const wins = rating?.wins ?? 0
  const rewardKey = wins >= 10 ? 'season-participation' : null
  const [reward] = rewardKey ? await db.select().from(pvpSeasonRewards).where(and(eq(pvpSeasonRewards.userId, user.id), eq(pvpSeasonRewards.season, SEASON), eq(pvpSeasonRewards.rewardKey, rewardKey))).limit(1) : []
  return NextResponse.json({ season: SEASON, reward: reward ?? (rewardKey ? { rewardKey, status: 'available' } : null), eligible: Boolean(rewardKey) })
}

export async function POST() {
  const user = await getUser()
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  try {
    const result = await db.transaction(async (tx) => {
      const [rating] = await tx.select().from(pvpRatings).where(eq(pvpRatings.userId, user.id)).limit(1).for('update')
      if ((rating?.wins ?? 0) < 10) return { status: 409 as const, error: '完成 10 场胜利后才可领取赛季奖励' }
      const rewardKey = 'season-participation'
      const [existing] = await tx.select().from(pvpSeasonRewards).where(and(eq(pvpSeasonRewards.userId, user.id), eq(pvpSeasonRewards.season, SEASON), eq(pvpSeasonRewards.rewardKey, rewardKey))).limit(1)
      if (existing?.status === 'claimed') return { reward: existing, alreadyClaimed: true }
      if (existing) {
        const [reward] = await tx.update(pvpSeasonRewards).set({ status: 'claimed', claimedAt: new Date() }).where(eq(pvpSeasonRewards.id, existing.id)).returning()
        return { reward, claimed: true }
      }
      const [inserted] = await tx.insert(pvpSeasonRewards).values({ id: crypto.randomUUID(), userId: user.id, season: SEASON, rewardKey, status: 'claimed', claimedAt: new Date() }).onConflictDoNothing({ target: [pvpSeasonRewards.userId, pvpSeasonRewards.season, pvpSeasonRewards.rewardKey] }).returning()
      if (inserted) return { reward: inserted, claimed: true }
      const [existingAfterRace] = await tx.select().from(pvpSeasonRewards).where(and(eq(pvpSeasonRewards.userId, user.id), eq(pvpSeasonRewards.season, SEASON), eq(pvpSeasonRewards.rewardKey, rewardKey))).limit(1)
      return { reward: existingAfterRace, alreadyClaimed: true }
    })
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json(result)
  } catch (error) {
    console.error('[pvp/rewards] claim failed', error)
    return NextResponse.json({ error: '领取奖励暂时失败，请重试' }, { status: 500 })
  }
}
