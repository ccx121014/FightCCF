import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { gameCharacters, gameProfiles } from '@/lib/db/schema'

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() })
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  const { id } = await params

  try {
    const result = await db.transaction(async (tx) => {
      const [profile] = await tx.select().from(gameProfiles).where(eq(gameProfiles.userId, userId)).limit(1).for('update')
      const [character] = await tx.select().from(gameCharacters).where(and(eq(gameCharacters.id, id), eq(gameCharacters.userId, userId))).limit(1).for('update')
      if (!character || !profile) return { status: 404 as const, error: '角色不存在' }
      const cost = character.level * 120
      if (profile.coins < cost) return { status: 400 as const, error: '金币不足' }
      const level = character.level + 1
      const power = character.power + 160
      await tx.update(gameCharacters).set({ level, power }).where(eq(gameCharacters.id, character.id))
      await tx.update(gameProfiles).set({ coins: profile.coins - cost, updatedAt: new Date() }).where(eq(gameProfiles.id, profile.id))
      return { character: { ...character, level, power }, coins: profile.coins - cost, cost }
    })
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json(result)
  } catch (error) {
    console.error('[upgrade] failed', error)
    return NextResponse.json({ error: '升级暂时无法完成，请重试' }, { status: 500 })
  }
}
