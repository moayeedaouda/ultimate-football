import type { EpgFeedConfig } from './tv.js';
import { DemoProvider } from './demo.js';
import {
  ApiFootballProvider, FootballDataProvider, type FootballProvider, OpenFootballProvider,
} from '@ufa/core';

export interface FeedConfig {
  name: string;
  url: string;
  /** Standardkategorier för flödet. */
  categories?: string[];
  /** Bekräftelse att källans villkor tillåter visning av rubrik + kort utdrag + länk. */
  licensed: boolean;
  /** official = klubb/liga/förbund (räknas som bekräftat), media, agency = nyhetsbyrå. */
  kind?: 'official' | 'media' | 'agency';
  /** Visa källans bilder (endast om licensen omfattar bilder). */
  allowImages?: boolean;
  language?: string;
}

export interface Config {
  port: number;
  apiFootballKey?: string;
  apiFootballMode: 'direct' | 'rapidapi';
  footballDataKey?: string;
  aiEnabled: boolean;
  newsFeeds: FeedConfig[];
  scorebatToken?: string;
  supabaseUrl?: string;
  supabaseServiceKey?: string;
  expoAccessToken?: string;
  allowedOrigins: string[];
  epgFeeds: EpgFeedConfig[];
  sportmonksToken?: string;
  sportmonksTvCountryId?: string;
  tvEditorialFile?: string;
  /** Visa tydligt märkt testdata (separat leverantör "demo"). */
  demoData: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  let feeds: FeedConfig[] = [];
  if (env.NEWS_FEEDS) {
    try {
      feeds = (JSON.parse(env.NEWS_FEEDS) as FeedConfig[]).filter((f) => f.licensed === true);
    } catch {
      console.warn('NEWS_FEEDS är inte giltig JSON – inga nyhetskällor laddas.');
    }
  }
  let epg: EpgFeedConfig[] = [];
  if (env.TV_EPG_FEEDS) {
    try {
      epg = JSON.parse(env.TV_EPG_FEEDS) as EpgFeedConfig[];
    } catch {
      console.warn('TV_EPG_FEEDS är inte giltig JSON – inga tablåer laddas.');
    }
  }
  return {
    epgFeeds: epg,
    sportmonksToken: env.SPORTMONKS_TOKEN || undefined,
    sportmonksTvCountryId: env.SPORTMONKS_TV_COUNTRY_ID || undefined,
    tvEditorialFile: env.TV_EDITORIAL_FILE || undefined,
    demoData: env.DEMO_DATA === '1' || env.DEMO_DATA === 'true',
    port: Number(env.PORT ?? 8787),
    apiFootballKey: env.API_FOOTBALL_KEY || undefined,
    apiFootballMode: env.API_FOOTBALL_MODE === 'rapidapi' ? 'rapidapi' : 'direct',
    footballDataKey: env.FOOTBALL_DATA_KEY || undefined,
    aiEnabled: !!env.AI_MODEL && !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE),
    newsFeeds: feeds,
    scorebatToken: env.SCOREBAT_TOKEN || undefined,
    supabaseUrl: env.SUPABASE_URL || undefined,
    supabaseServiceKey: env.SUPABASE_SERVICE_ROLE_KEY || undefined,
    expoAccessToken: env.EXPO_ACCESS_TOKEN || undefined,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '*').split(',').map((s) => s.trim()),
  };
}

/** Bygger leverantörslistan i prioritetsordning: licensierade livekällor först, öppen data sist. */
export function buildProviders(cfg: Config): FootballProvider[] {
  const list: FootballProvider[] = [];
  if (cfg.apiFootballKey) list.push(new ApiFootballProvider({ apiKey: cfg.apiFootballKey, mode: cfg.apiFootballMode }));
  if (cfg.footballDataKey) list.push(new FootballDataProvider({ apiKey: cfg.footballDataKey }));
  list.push(new OpenFootballProvider());
  // Testdata läggs sist och har egna id:n (demo:) – blandas aldrig ihop med riktiga matcher.
  if (cfg.demoData) list.push(new DemoProvider());
  return list;
}
