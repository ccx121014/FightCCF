import { create } from 'zustand';
import type { GachaRecord, PityState } from '@shared/types';

// 保底与召唤记录以服务端 game_states 为准，抽卡结果由服务端随机并落库。
interface GachaState {
  pity: Record<string, PityState>;
  history: GachaRecord[];

  getPity: (poolId: string) => PityState;
}

function ensurePity(pity: Record<string, PityState>, poolId: string): PityState {
  return pity[poolId] ?? { poolId, sinceLegendary: 0, sinceEpic: 0, totalPulls: 0 };
}

export const useGachaStore = create<GachaState>()((set, get) => ({
  pity: {},
  history: [],

  getPity(poolId) {
    return ensurePity(get().pity, poolId);
  },
}));
