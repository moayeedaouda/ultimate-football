/**
 * Inbyggt läge: appens API körs i appen själv i stället för på en server.
 * Används när EXPO_PUBLIC_API_URL inte är satt (t.ex. `npx expo start` + Expo Go).
 * Datakällan är openfootball, hämtad direkt från GitHub av telefonen. Ingen livekälla, AI,
 * TV-tablå eller nyheter – de kräver nycklar och en server, och appen säger då att källan saknas.
 * Röster och enhetsinställningar ligger bara i minnet och försvinner när appen startas om.
 */
import { DataHub, OpenFootballProvider } from '@ufa/core';
import { createApp } from '../../../server/src/app';
import { MemoryVoteStore } from '../../../server/src/insights';
import { LiveService } from '../../../server/src/live';
import { NewsService } from '../../../server/src/news';
import { MemoryDeviceStore } from '../../../server/src/store';
import { TvService } from '../../../server/src/tv';
import { VideoService } from '../../../server/src/video';

type EmbeddedApp = ReturnType<typeof createApp>;
let app: EmbeddedApp | null = null;

export function embeddedApp(): EmbeddedApp {
  if (app) return app;
  const hub = new DataHub([new OpenFootballProvider()]);
  const devices = new MemoryDeviceStore();
  const none = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
  app = createApp({
    hub, devices, votes: new MemoryVoteStore(), cors: false,
    tv: new TvService(hub, { epgFeeds: [], fetch: none }),
    live: new LiveService(hub, devices, undefined, 60_000),
    news: new NewsService([], none, () => []),
    video: new VideoService(undefined, none),
  });
  void hub.warmSearch().catch(() => undefined);
  return app;
}
