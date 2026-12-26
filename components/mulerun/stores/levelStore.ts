import { create } from 'zustand';
import type { LevelProgress } from '@shared/types';
import { LEVELS } from '@/data/levels';

// 关卡进度以服务端 game_states 为准，写操作统一走 gameActions。
interface LevelState {
  progress: Record<string, LevelProgress>;

  getProgress: (levelId: string) => LevelProgress | undefined;
  isUnlocked: (levelId: string) => boolean;
  getChapterStars: (chapter: number) => number;
  totalStars: () => number;
}

export const useLevelStore = create<LevelState>()((set, get) => ({
  progress: {},

  getProgress(levelId) {
    return get().progress[levelId];
  },

  isUnlocked(levelId) {
    const level = LEVELS.find((l) => l.id === levelId);
    if (!level) return false;
    // 每章第一关默认解锁
    if (level.levelNumber === 1) {
      if (level.chapter === 1) return true;
      // 后续章节需上一章 BOSS 通关
      const prevChapterLevels = LEVELS.filter((l) => l.chapter === level.chapter - 1);
      const boss = prevChapterLevels[prevChapterLevels.length - 1];
      return !!get().progress[boss.id]?.completed;
    }
    // 同章前一关通关
    const prevLevel = LEVELS.find(
      (l) => l.chapter === level.chapter && l.levelNumber === level.levelNumber - 1
    );
    return prevLevel ? !!get().progress[prevLevel.id]?.completed : false;
  },

  getChapterStars(chapter) {
    return LEVELS.filter((l) => l.chapter === chapter).reduce(
      (sum, l) => sum + (get().progress[l.id]?.stars ?? 0),
      0
    );
  },

  totalStars() {
    return Object.values(get().progress).reduce((s, p) => s + (p?.stars ?? 0), 0);
  },
}));
