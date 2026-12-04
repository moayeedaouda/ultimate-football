import { serve } from '@hono/node-server';
import { DataHub } from '@ufa/core';
import { FootballAnalyst } from './ai/analyst.js';
import { createApp } from './app.js';
import { buildProviders, loadConfig } from './config.js';
import { LiveService } from './live.js';
import { NewsService } from './news.js';
import { ExpoPushSender } from './push.js';
import { MemoryDeviceStore, SupabaseDeviceStore } from './store.js';
import { VideoService } from './video.js';

const cfg = loadConfig();
const providers = buildProviders(cfg);
const hub = new DataHub(providers);
const devices = cfg.supabaseUrl && cfg.supabaseServiceKey ? new SupabaseDeviceStore(cfg.supabaseUrl, cfg.supabaseServiceKey) : new MemoryDeviceStore();
const liveProvider = providers.find((p) => p.isLiveSource);
const live = new LiveService(hub, devices, new ExpoPushSender(cfg.expoAccessToken), liveProvider?.liveRefreshMs ?? 60_000);
// Entiteter (lag/ligor) för taggning av nyheter → personligt flöde per följt lag.
const news = new NewsService(cfg.newsFeeds, fetch, () =>
  hub.search.docs(['team', 'competition']).map((d) => ({ id: d.id, names: [d.title, ...(d.aliases ?? [])] })),
);
const video = new VideoService(cfg.scorebatToken);
const analyst = cfg.aiEnabled ? new FootballAnalyst(hub) : undefined;

const app = createApp({ hub, live, news, video, devices, analyst, allowedOrigins: cfg.allowedOrigins });

serve({ fetch: app.fetch, port: cfg.port }, (info) => {
  console.log(`Ultimate Football API på http://localhost:${info.port}`);
  console.log(`Datakällor: ${providers.map((p) => p.label).join(', ')}`);
  console.log(`AI: ${analyst ? 'på' : 'av (ANTHROPIC_API_KEY saknas)'} | Nyheter: ${news.configured ? cfg.newsFeeds.length + ' flöden' : 'av'} | Video: ${video.configured ? 'på' : 'av'}`);
  void hub.warmSearch().catch(() => undefined);
});
