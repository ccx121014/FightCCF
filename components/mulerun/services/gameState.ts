import type { BattleRating } from '@shared/types';
import type { GameSnapshot } from '@/lib/fightccf/game-state';

export type GameActionInput =
  | {
      action: 'battle_result';
      levelId: string;
      victory: boolean;
      rating: BattleRating;
      timeUsed: number;
      maxCombo: number;
      totalDamage: number;
    }
  | { action: 'gacha_pull'; poolId: string; count: 1 | 10 }
  | { action: 'select_character'; characterId: string }
  | { action: 'buy_product'; productId: string }
  | { action: 'claim_achievement'; achievementId: string }
  | { action: 'daily_check_in' }
  | { action: 'claim_daily_mission'; missionId: string };

export class GameRequestError extends Error {
  code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'GameRequestError';
    this.code = code;
  }
}

async function readResponse<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!response.ok) {
    throw new GameRequestError(data.error || `请求失败 (${response.status})`, data.code);
  }
  return data as T;
}

export async function fetchGameSnapshot(): Promise<GameSnapshot> {
  const response = await fetch('/api/game/state', { cache: 'no-store', credentials: 'same-origin' });
  return readResponse<GameSnapshot>(response);
}

export async function postGameAction<T = unknown>(
  payload: GameActionInput
): Promise<{ snapshot: GameSnapshot; result: T }> {
  const response = await fetch('/api/game/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  });
  return readResponse<{ snapshot: GameSnapshot; result: T }>(response);
}
