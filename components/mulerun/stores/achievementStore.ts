import { create } from 'zustand';

// 已领取成就以服务端 game_states 为准。
interface AchievementState {
  claimed: Record<string, boolean>;

  isClaimed: (id: string) => boolean;
}

export const useAchievementStore = create<AchievementState>()((set, get) => ({
  claimed: {},

  isClaimed(id) {
    return !!get().claimed[id];
  },
}));
