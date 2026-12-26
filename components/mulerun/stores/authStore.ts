import { create } from 'zustand';
import type { User, Reward } from '@shared/types';
import { authClient } from '@/lib/auth-client';
import type { GameSnapshot } from '@/lib/fightccf/game-state';
import { fetchGameSnapshot } from '@/services/gameState';
import { hydrateGameStores, resetGameStores, snapshotToUser } from './gameSync';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  /** 正在校验 Better Auth 会话并拉取服务端游戏进度 */
  isHydrating: boolean;
  isLoading: boolean;
  error: string | null;

  login: (email: string, password: string) => Promise<void>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
  refresh: () => Promise<void>;
  applySnapshot: (snapshot: GameSnapshot) => void;
  clearError: () => void;
}

function translateAuthError(message: string | undefined, fallback: string): string {
  const text = (message ?? '').toLowerCase();
  if (text.includes('already exists') || text.includes('user exists')) return '该邮箱已被注册';
  if (text.includes('invalid email or password')) return '邮箱或密码错误';
  if (text.includes('password') && (text.includes('too short') || text.includes('at least') || text.includes('minimum'))) return '密码至少需要 8 位';
  if (text.includes('invalid email')) return '邮箱格式不正确';
  if (text.includes('name') && (text.includes('too short') || text.includes('too long'))) return '用户名长度不符合要求';
  if (text.includes('too many')) return '操作过于频繁，请稍后再试';
  if (message) console.warn('[v0] unmapped auth error', message);
  return fallback;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  user: null,
  isAuthenticated: false,
  isHydrating: true,
  isLoading: false,
  error: null,

  applySnapshot(snapshot) {
    hydrateGameStores(snapshot);
    set({
      user: snapshotToUser(snapshot),
      isAuthenticated: true,
      isHydrating: false,
      isLoading: false,
      error: null,
    });
  },

  async login(email, password) {
    set({ isLoading: true, error: null });
    try {
      const result = await authClient.signIn.email({ email, password });
      if (result.error) {
        throw new Error(translateAuthError(result.error.message, '登录失败，请检查邮箱和密码'));
      }
      const snapshot = await fetchGameSnapshot();
      get().applySnapshot(snapshot);
    } catch (error) {
      const message = error instanceof Error ? error.message : '登录失败，请检查邮箱和密码';
      set({ isLoading: false, isHydrating: false, error: message });
      throw error;
    }
  },

  async register(email, username, password) {
    set({ isLoading: true, error: null });
    try {
      const result = await authClient.signUp.email({ email, password, name: username });
      if (result.error) {
        throw new Error(translateAuthError(result.error.message, '注册失败，请稍后重试'));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '注册失败，请稍后重试';
      set({ isLoading: false, isHydrating: false, error: message });
      throw error;
    }

    try {
      const snapshot = await fetchGameSnapshot();
      get().applySnapshot(snapshot);
    } catch (error) {
      console.error('[v0] game state init failed after register', error);
      const message = '账号已创建，但游戏档案初始化失败，请重新登录';
      set({ isLoading: false, isHydrating: false, error: message });
      throw new Error(message);
    }
  },

  async logout() {
    try {
      await authClient.signOut();
    } catch (error) {
      console.warn('[v0] sign out request failed', error);
    }
    resetGameStores();
    set({ user: null, isAuthenticated: false, isHydrating: false, isLoading: false, error: null });
  },

  async checkAuth() {
    try {
      const session = await authClient.getSession();
      if (!session?.data?.session) {
        resetGameStores();
        set({ user: null, isAuthenticated: false, isHydrating: false });
        return;
      }
      const snapshot = await fetchGameSnapshot();
      get().applySnapshot(snapshot);
    } catch (error) {
      console.error('[v0] session check failed', error);
      resetGameStores();
      set({ user: null, isAuthenticated: false, isHydrating: false });
    }
  },

  async refresh() {
    const snapshot = await fetchGameSnapshot();
    get().applySnapshot(snapshot);
  },

  clearError() {
    set({ error: null });
  },
}));

export type { Reward };
