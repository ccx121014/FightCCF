import { create } from 'zustand';
import type { UserCharacter } from '@shared/types';

// 角色数据以服务端 game_states 为准，这里仅保存当前会话的快照。
interface CharacterState {
  owned: UserCharacter[];
  selectedId: string;
  initialized: boolean;
  isOwned: (characterId: string) => boolean;
}

export const useCharacterStore = create<CharacterState>()((set, get) => ({
  owned: [],
  selectedId: 'bubble_sort',
  initialized: false,

  isOwned(characterId) {
    return get().owned.some((c) => c.characterId === characterId);
  },
}));
