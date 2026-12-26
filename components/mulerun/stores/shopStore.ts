import { create } from 'zustand';

// 限购计数以服务端 game_states 为准。
interface ShopState {
  purchased: Record<string, number>;
}

export const useShopStore = create<ShopState>()(() => ({
  purchased: {},
}));
