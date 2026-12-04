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
import Anthropic from '@anthropic-ai/sdk';
import { demoBroadcasts, demoNews } from './demo.js';
import { DigestService } from './digest.js';
import { editorialFromFile, TvService } from './tv.js';
import { MemoryVoteStore, SupabaseVoteStore } from './insights.js';

const cfg = loadConfig();
const providers = buildProviders(cfg);
const hub = new DataHub(providers);
const devices = cfg.supabaseUrl && cfg.supabaseServiceKey ? new SupabaseDeviceStore(cfg.supabaseUrl, cfg.supabaseServiceKey) : new MemoryDeviceStore();
const votes = cfg.supabaseUrl && cfg.supabaseServiceKey ? new SupabaseVoteStore(cfg.supabaseUrl, cfg.supabaseServiceKey) : new MemoryVoteStore();
const liveProvider = providers.find((p) => p.isLiveSource);
const live = new LiveService(hub, devices, new ExpoPushSender(cfg.expoAccessToken), liveProvider?.liveRefreshMs ?? 60_000);
// Entiteter (lag/ligor) för taggning av nyheter → personligt flöde per följt lag.
const news = new NewsService(cfg.newsFeeds, fetch, () =>
  hub.search.docs(['team', 'competition', 'player']).map((d) => ({ id: d.id, names: [d.title, ...(d.aliases ?? [])] })),
  cfg.demoData ? () => demoNews() : undefined,
);
const tv = new TvService(hub, {
  epgFeeds: cfg.epgFeeds,
  sportmonksToken: cfg.sportmonksToken,
  sportmonksCountryId: cfg.sportmonksTvCountryId,
  editorial: cfg.tvEditorialFile ? editorialFromFile(cfg.tvEditorialFile) : undefined,
  extra: cfg.demoData ? [demoBroadcasts] : undefined,
});
const video = new VideoService(cfg.scorebatToken);
const ai = cfg.aiEnabled ? new Anthropic() : undefined;
const analyst = ai ? new FootballAnalyst({ hub, tv, news }, ai) : undefined;
const digest = new DigestService(hub, devices, live, news, tv);
digest.start();

const app = createApp({ hub, live, news, video, devices, analyst, tv, ai, votes, allowedOrigins: cfg.allowedOrigins });

serve({ fetch: app.fetch, port: cfg.port }, (info) => {
  console.log(`Ultimate Football API på http://localhost:${info.port}`);
  console.log(`Datakällor: ${providers.map((p) => p.label).join(', ')}`);
  console.log(`AI: ${analyst ? 'på' : 'av (ANTHROPIC_API_KEY eller AI_MODEL saknas)'} | Nyheter: ${news.configured ? cfg.newsFeeds.length + ' flöden' : 'av'} | TV: ${tv.configured ? 'på' : 'av'} | Video: ${video.configured ? 'på' : 'av'}`);
  if (cfg.demoData) console.log('OBS: TESTDATA är påslaget (DEMO_DATA=1) – påhittade lag visas, tydligt märkta.');
  void hub.warmSearch().catch(() => undefined);
});
