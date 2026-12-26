import type { User } from '@shared/types';
import { getRankByRating } from '@shared/constants';
import type { GameSnapshot } from '@/lib/fightccf/game-state';
import { useCharacterStore } from './characterStore';
import { useLevelStore } from './levelStore';
import { useGachaStore } from './gachaStore';
import { useAchievementStore } from './achievementStore';
import { useShopStore } from './shopStore';
import { useDailyStore } from './dailyStore';
import { createDailyCheckInState, createDailyMissionState } from '@/lib/fightccf/daily';

export function snapshotToUser(snapshot: GameSnapshot): User {
  const { state, user, pvp } = snapshot;
  const rank = getRankByRating(pvp.rating);
  return {
    id: user.id,
    email: user.email,
    username: user.name,
    avatarUrl: user.image ?? undefined,
    level: state.level,
    exp: state.exp,
    currency: { gold: state.gold, diamond: state.diamond, honorPoints: state.honorPoints },
    pvpRating: pvp.rating,
    pvpRank: rank.id,
    pvpStars: 0,
    stats: state.stats,
    settings: state.settings,
    createdAt: user.createdAt || new Date().toISOString(),
  };
}

export function hydrateGameStores(snapshot: GameSnapshot): void {
  const { state } = snapshot;
  useCharacterStore.setState({
    owned: state.characters.owned,
    selectedId: state.characters.selectedId,
    initialized: true,
  });
  useLevelStore.setState({ progress: state.levels });
  useGachaStore.setState({ pity: state.gacha.pity, history: state.gacha.history });
  useAchievementStore.setState({ claimed: state.achievements.claimed });
  useShopStore.setState({ purchased: state.shop.purchased });
  useDailyStore.setState({ checkIn: state.dailyCheckIn, missions: state.daily });
}

export function resetGameStores(): void {
  useCharacterStore.setState({ owned: [], selectedId: 'bubble_sort', initialized: false });
  useLevelStore.setState({ progress: {} });
  useGachaStore.setState({ pity: {}, history: [] });
  useAchievementStore.setState({ claimed: {} });
  useShopStore.setState({ purchased: {} });
  useDailyStore.setState({ checkIn: createDailyCheckInState(), missions: createDailyMissionState() });
}
