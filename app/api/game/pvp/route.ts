import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { settlePvpMatch } from '@/lib/fightccf/game-store'

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  const user = session?.user
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 })

  const body = (await request.json().catch(() => ({}))) as { mode?: unknown; victory?: unknown; score?: unknown }
  const mode = body.mode === 'casual' ? 'casual' : 'ranked'
  const victory = body.victory === true
  const rawScore = typeof body.score === 'number' && Number.isFinite(body.score) ? body.score : 50
  const score = Math.max(0, Math.min(100, Math.round(rawScore)))
  const ratingChange = mode === 'casual' ? 0 : victory ? 18 + Math.round(score / 10) : -12

  try {
    const { snapshot, reward } = await settlePvpMatch(user, { victory, mode, score, ratingChange })
    return NextResponse.json({
      victory,
      score,
      ratingChange,
      reward: reward.gold,
      xp: reward.exp,
      honorPoints: reward.honorPoints,
      diamond: reward.diamond,
      snapshot,
    })
  } catch (error) {
    console.error('[game/pvp] settle failed', error)
    return NextResponse.json({ error: '对局结果保存失败，请重试' }, { status: 500 })
  }
}
