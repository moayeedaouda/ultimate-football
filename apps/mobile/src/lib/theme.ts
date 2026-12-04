import { useColorScheme } from 'react-native';
import { usePrefs } from './store';

/** Designsystem – egen identitet: djup marinblå bas, elektrisk mintgrön accent, varm orange för live. */
export interface Palette {
  bg: string;
  surface: string;
  card: string;
  cardAlt: string;
  border: string;
  text: string;
  textDim: string;
  textFaint: string;
  accent: string;
  accentText: string;
  live: string;
  win: string;
  draw: string;
  loss: string;
  home: string;
  away: string;
  warning: string;
  zone: Record<string, string>;
}

const zones = {
  champions: '#2E7CF6',
  europe: '#F59E0B',
  'europe-qualifier': '#22B8CF',
  promotion: '#2EE6A6',
  'promotion-playoff': '#9AE6B4',
  playoff: '#A78BFA',
  'relegation-playoff': '#FB923C',
  relegation: '#EF4444',
};

export const dark: Palette = {
  bg: '#0B0F14', surface: '#10161E', card: '#151C26', cardAlt: '#1B2430', border: '#232E3C',
  text: '#F2F5F9', textDim: '#A3AFBF', textFaint: '#6B7889',
  accent: '#2EE6A6', accentText: '#04140E', live: '#FF6B3D',
  win: '#2EE6A6', draw: '#8B97A8', loss: '#FF5C5C', home: '#2EE6A6', away: '#7C9CFF', warning: '#FBBF24', zone: zones,
};

export const light: Palette = {
  bg: '#F3F5F8', surface: '#FFFFFF', card: '#FFFFFF', cardAlt: '#EEF1F5', border: '#E1E6EC',
  text: '#0D141C', textDim: '#4B5868', textFaint: '#8592A3',
  accent: '#0BBF85', accentText: '#FFFFFF', live: '#F0521E',
  win: '#0BBF85', draw: '#8592A3', loss: '#E5484D', home: '#0BBF85', away: '#4F6BED', warning: '#D97706', zone: zones,
};

export const space = (n: number) => n * 4;
export const radius = { sm: 8, md: 12, lg: 18, pill: 999 };
export const font = {
  h1: { fontSize: 28, fontWeight: '800' as const, letterSpacing: -0.5 },
  h2: { fontSize: 20, fontWeight: '700' as const, letterSpacing: -0.2 },
  h3: { fontSize: 16, fontWeight: '700' as const },
  body: { fontSize: 15, fontWeight: '400' as const },
  small: { fontSize: 13, fontWeight: '500' as const },
  tiny: { fontSize: 11, fontWeight: '600' as const, letterSpacing: 0.4 },
  score: { fontSize: 18, fontWeight: '800' as const, fontVariant: ['tabular-nums' as const] },
};

export function useTheme(): { c: Palette; isDark: boolean } {
  const system = useColorScheme();
  const pref = usePrefs((s) => s.theme);
  const isDark = pref === 'system' ? system !== 'light' : pref === 'dark';
  return { c: isDark ? dark : light, isDark };
}
