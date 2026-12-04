/**
 * Webbdemo: kör appens API i webbläsaren mot en ögonblicksbild av openfootball.
 * Laddas före appen. Alla anrop till http://localhost:8787 besvaras här i stället för av en
 * server; datakällan läser sidans egna filer (data/…) i stället för raw.githubusercontent.com.
 * Ingen livekälla, ingen AI, inga nyheter/TV – appen visar då samma "saknas"-besked som annars.
 */
import { DataHub, type FetchLike, OpenFootballProvider } from '../../packages/core/src/index';
import { createApp } from '../server/src/app';
import { MemoryVoteStore } from '../server/src/insights';
import { LiveService } from '../server/src/live';
import { NewsService } from '../server/src/news';
import { MemoryDeviceStore } from '../server/src/store';
import { TvService } from '../server/src/tv';
import { VideoService } from '../server/src/video';

declare global {
  interface Window { __UFA_BASE: string; __UFA_SNAPSHOT?: { takenAt: string; files: string[] } }
}

const API = 'http://localhost:8787';
const RAW = 'https://raw.githubusercontent.com/openfootball/';
const base = window.__UFA_BASE;
const realFetch = window.fetch.bind(window);

let index: Promise<Set<string>> | null = null;
const files = () => (index ??= realFetch(`${base}data/index.json`).then((r) => r.json()).then((j: { takenAt: string; files: string[] }) => {
  window.__UFA_SNAPSHOT = j;
  return new Set(j.files);
}));

// Ögonblicksbildens fetch: samma svar som GitHub skulle ge, eller 404 om filen inte finns.
const snapshotFetch: FetchLike = async (url) => {
  const rel = url.startsWith(RAW) ? url.slice(RAW.length) : '';
  if (rel && (await files()).has(rel)) {
    const r = await realFetch(`${base}data/${rel}`);
    const text = await r.text();
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => JSON.parse(text), text: async () => text };
  }
  return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}), text: async () => 'Not found' };
};

const hub = new DataHub([new OpenFootballProvider({ fetch: snapshotFetch })]);
const devices = new MemoryDeviceStore();
const noFetch = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
const tv = new TvService(hub, { epgFeeds: [], fetch: noFetch });
const app = createApp({
  hub, devices, tv, votes: new MemoryVoteStore(),
  live: new LiveService(hub, devices, undefined, 60_000),
  news: new NewsService([], noFetch, () => []),
  video: new VideoService(undefined, noFetch),
});
void hub.warmSearch().catch(() => undefined);

window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith(API)) {
    // Livestream (SSE) finns inte i demon – appen faller då tillbaka till polling.
    if (url.includes('/live/stream')) return new Response('', { status: 404 });
    return app.request(url.slice(API.length), init);
  }
  return realFetch(input, init);
}) as typeof fetch;
