import { useAuthStore } from '@/stores/authStore';
import type {
  BattleSettlement,
  CheckInClaimResult,
  ClaimResult,
  DailyMissionClaimResult,
  GachaPullResult,
  PurchaseResult,
} from '@/lib/fightccf/game-state';
import { fetchGameSnapshot, postGameAction, type GameActionInput } from './gameState';

async function runAction<T>(payload: GameActionInput): Promise<T> {
  const { snapshot, result } = await postGameAction<T>(payload);
  useAuthStore.getState().applySnapshot(snapshot);
  return result;
}

export function submitBattleResult(
  input: Omit<Extract<GameActionInput, { action: 'battle_result' }>, 'action'>
): Promise<BattleSettlement> {
  return runAction<BattleSettlement>({ action: 'battle_result', ...input });
}

export function pullGacha(poolId: string, count: 1 | 10): Promise<GachaPullResult> {
  return runAction<GachaPullResult>({ action: 'gacha_pull', poolId, count });
}

export function selectCharacter(characterId: string): Promise<{ characterId: string }> {
  return runAction<{ characterId: string }>({ action: 'select_character', characterId });
}

export function buyShopProduct(productId: string): Promise<PurchaseResult> {
  return runAction<PurchaseResult>({ action: 'buy_product', productId });
}

export function claimAchievement(achievementId: string): Promise<ClaimResult> {
  return runAction<ClaimResult>({ action: 'claim_achievement', achievementId });
}

export function claimDailyCheckIn(): Promise<CheckInClaimResult> {
  return runAction<CheckInClaimResult>({ action: 'daily_check_in' });
}

export function claimDailyMission(missionId: string): Promise<DailyMissionClaimResult> {
  return runAction<DailyMissionClaimResult>({ action: 'claim_daily_mission', missionId });
}

export async function refreshGameState() {
  const snapshot = await fetchGameSnapshot();
  useAuthStore.getState().applySnapshot(snapshot);
  return snapshot;
}
