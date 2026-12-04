import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AlertType, NotificationPrefs, SavedXI } from '@ufa/core';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * "Smart minne": allt som appen kommer ihåg sparas lokalt på enheten, under användarens
 * kontroll. Inget skickas till servern förutom pushtoken + notisinställningar, och bara om
 * användaren slår på notiser. Allt kan ändras och raderas i Inställningar.
 */
export interface FollowEntity {
  id: string;
  name: string;
  image?: string;
  subtitle?: string;
}

export type HomeSection = 'briefing' | 'live' | 'favorites' | 'today' | 'bigMatches' | 'upcoming' | 'results' | 'tv' | 'injuries' | 'transfers' | 'birthdays' | 'form' | 'weekStats' | 'news' | 'leagues' | 'ai';

export const ALL_SECTIONS: HomeSection[] = ['briefing', 'live', 'favorites', 'bigMatches', 'today', 'tv', 'upcoming', 'results', 'injuries', 'transfers', 'birthdays', 'form', 'weekStats', 'ai', 'news', 'leagues'];

export const SECTION_LABELS: Record<HomeSection, string> = {
  briefing: 'Dagens briefing', live: 'Live just nu', favorites: 'Mina lag', today: 'Dagens matcher', bigMatches: 'Största matcherna',
  upcoming: 'Kommande', results: 'Senaste resultat', tv: 'På TV idag', injuries: 'Skador i mina lag', transfers: 'Övergångar',
  birthdays: 'Födelsedagar', form: 'Form', weekStats: 'Veckans statistik', news: 'Nyheter', leagues: 'Populära ligor', ai: 'AI-analyser',
};

export type FollowKind = 'teams' | 'players' | 'competitions' | 'countries' | 'nationalTeams';

export interface PrefsState {
  theme: 'system' | 'dark' | 'light';
  language: 'sv' | 'en';
  teams: FollowEntity[];
  players: FollowEntity[];
  competitions: FollowEntity[];
  countries: FollowEntity[];
  nationalTeams: FollowEntity[];
  /** Egna startelvor – sparas bara lokalt. */
  lineups: SavedXI[];
  recentSearches: string[];
  homeSections: Array<{ id: HomeSection; visible: boolean }>;
  notifications: {
    enabled: boolean;
    types: Partial<Record<AlertType, boolean>>;
    overrides: NotificationPrefs['overrides'];
    quietHours?: { from: number; to: number };
  };
  deviceId: string;
  rememberSearches: boolean;
  /** Spoilerfritt läge: resultat döljs tills man trycker fram dem. */
  spoilerFree: boolean;
  /** Matcher vars resultat användaren har visat i spoilerfritt läge. */
  revealed: string[];

  setTheme(t: PrefsState['theme']): void;
  setLanguage(l: PrefsState['language']): void;
  toggleFollow(kind: FollowKind, e: FollowEntity): void;
  isFollowing(kind: FollowKind, id: string): boolean;
  saveLineup(xi: SavedXI): void;
  deleteLineup(id: string): void;
  addSearch(q: string): void;
  clearSearches(): void;
  setRememberSearches(v: boolean): void;
  setSpoilerFree(v: boolean): void;
  reveal(fixtureId: string): void;
  moveSection(id: HomeSection, dir: -1 | 1): void;
  toggleSection(id: HomeSection): void;
  setNotifications(n: Partial<PrefsState['notifications']>): void;
  setOverride(entityKey: string, type: AlertType, value: boolean | undefined): void;
  resetAll(): void;
}

const randomId = () => Array.from({ length: 24 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');

const initial = () => ({
  theme: 'system' as const,
  language: 'sv' as const,
  teams: [],
  players: [],
  competitions: [
    { id: 'allsvenskan', name: 'Allsvenskan' },
    { id: 'premier-league', name: 'Premier League' },
    { id: 'champions-league', name: 'Champions League' },
  ],
  countries: [],
  nationalTeams: [],
  lineups: [],
  recentSearches: [],
  homeSections: ALL_SECTIONS.map((id) => ({ id, visible: true })),
  notifications: { enabled: false, types: {}, overrides: {} },
  deviceId: randomId(),
  rememberSearches: true,
  spoilerFree: false,
  revealed: [] as string[],
});

export const usePrefs = create<PrefsState>()(
  persist(
    (set, get) => ({
      ...initial(),
      setTheme: (theme) => set({ theme }),
      setLanguage: (language) => set({ language }),
      toggleFollow: (kind, e) =>
        set((s) => ({ [kind]: s[kind].some((x) => x.id === e.id) ? s[kind].filter((x) => x.id !== e.id) : [...s[kind], e] }) as Partial<PrefsState>),
      isFollowing: (kind, id) => get()[kind].some((x) => x.id === id),
      addSearch: (q) => {
        if (!get().rememberSearches || q.trim().length < 2) return;
        set((s) => ({ recentSearches: [q.trim(), ...s.recentSearches.filter((x) => x !== q.trim())].slice(0, 10) }));
      },
      saveLineup: (xi) => set((s) => ({ lineups: [{ ...xi, updatedAt: new Date().toISOString() }, ...s.lineups.filter((x) => x.id !== xi.id)] })),
      deleteLineup: (id) => set((s) => ({ lineups: s.lineups.filter((x) => x.id !== id) })),
      clearSearches: () => set({ recentSearches: [] }),
      setSpoilerFree: (v) => set({ spoilerFree: v, revealed: [] }),
      reveal: (id) => set((st) => ({ revealed: [id, ...st.revealed.filter((x) => x !== id)].slice(0, 200) })),
      setRememberSearches: (v) => set(v ? { rememberSearches: true } : { rememberSearches: false, recentSearches: [] }),
      moveSection: (id, dir) =>
        set((s) => {
          const list = [...s.homeSections];
          const i = list.findIndex((x) => x.id === id);
          const j = i + dir;
          if (i < 0 || j < 0 || j >= list.length) return {};
          [list[i], list[j]] = [list[j]!, list[i]!];
          return { homeSections: list };
        }),
      toggleSection: (id) => set((s) => ({ homeSections: s.homeSections.map((x) => (x.id === id ? { ...x, visible: !x.visible } : x)) })),
      setNotifications: (n) => set((s) => ({ notifications: { ...s.notifications, ...n } })),
      setOverride: (key, type, value) =>
        set((s) => {
          const cur = { ...(s.notifications.overrides[key] ?? {}) };
          if (value === undefined) delete cur[type];
          else cur[type] = value;
          return { notifications: { ...s.notifications, overrides: { ...s.notifications.overrides, [key]: cur } } };
        }),
      resetAll: () => set({ ...initial() }),
    }),
    {
      name: 'ufa-prefs-v1',
      storage: createJSONStorage(() => AsyncStorage),
      version: 1,
      merge: (persisted, current) => {
        const p = persisted as Partial<PrefsState>;
        // Lägg till nya startsidesektioner som inte fanns när användaren sparade.
        const known = new Set((p.homeSections ?? []).map((x) => x.id));
        const homeSections = [...(p.homeSections ?? []), ...ALL_SECTIONS.filter((id) => !known.has(id)).map((id) => ({ id, visible: true }))];
        return { ...current, ...p, homeSections: p.homeSections ? homeSections : current.homeSections };
      },
    },
  ),
);

/** Inställningarna i det format servern använder för att avgöra notiser. */
export function toServerPrefs(s: PrefsState, tzOffsetMinutes: number): NotificationPrefs {
  return {
    types: s.notifications.types,
    overrides: s.notifications.overrides,
    followedTeams: [...s.teams, ...s.nationalTeams].map((t) => t.id),
    followedPlayers: s.players.map((p) => p.id),
    followedCompetitions: s.competitions.map((c) => c.id),
    quietHours: s.notifications.quietHours ? { ...s.notifications.quietHours, tzOffsetMinutes } : undefined,
  };
}
