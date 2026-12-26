import { create } from 'zustand';
import {
  createDailyCheckInState,
  createDailyMissionState,
  type DailyCheckInState,
  type DailyMissionState,
} from '@/lib/fightccf/daily';

// 以服务端 game_states 为准，随快照水合。
interface DailyState {
  checkIn: DailyCheckInState;
  missions: DailyMissionState;
}

export const useDailyStore = create<DailyState>()(() => ({
  checkIn: createDailyCheckInState(),
  missions: createDailyMissionState(),
}));
