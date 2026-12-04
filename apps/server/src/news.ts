import { categorize, cleanSummary, type NewsCategory, type NewsItem, rankNews, SwrCache, tagEntities } from '@ufa/core';
import { XMLParser } from 'fast-xml-parser';
import type { FeedConfig } from './config.js';

/**
 * Nyhetsaggregator för RSS/Atom-flöden från källor med tillåtelse. Vi lagrar och visar
 * endast rubrik, kort utdrag (≤280 tecken), källa, tid, ev. bild och länk till originalet.
 */
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text' });

type Fetch = typeof fetch;

export function parseFeed(xml: string, feed: FeedConfig): NewsItem[] {
  const doc = parser.parse(xml);
  const text = (v: unknown): string | undefined => {
    if (v === undefined || v === null) return undefined;
    if (typeof v === 'string' || typeof v === 'number') return String(v);
    if (typeof v === 'object' && '#text' in (v as object)) return String((v as Record<string, unknown>)['#text']);
    return undefined;
  };
  const arr = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
  const rss = arr(doc?.rss?.channel?.item) as Array<Record<string, unknown>>;
  const atom = arr(doc?.feed?.entry) as Array<Record<string, unknown>>;
  const items: NewsItem[] = [];
  for (const it of rss) {
    const url = text(it.link) ?? text(it.guid);
    const title = text(it.title);
    if (!url || !title) continue;
    const media = (it['media:thumbnail'] ?? it['media:content'] ?? it.enclosure) as Record<string, string> | undefined;
    items.push(build(feed, title, url, text(it.description), text(it.pubDate), media?.['@_url']));
  }
  for (const it of atom) {
    const links = arr(it.link as Record<string, string> | Array<Record<string, string>>);
    const url = links.find((l) => !l['@_rel'] || l['@_rel'] === 'alternate')?.['@_href'];
    const title = text(it.title);
    if (!url || !title) continue;
    items.push(build(feed, title, url, text(it.summary) ?? text(it.content), text(it.updated) ?? text(it.published)));
  }
  return items;
}

function build(feed: FeedConfig, title: string, url: string, desc: string | undefined, date: string | undefined, image?: string): NewsItem {
  const summary = cleanSummary(desc);
  const t = cleanSummary(title) ?? title;
  const published = date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : new Date().toISOString();
  return {
    id: `${feed.name}:${url}`,
    title: t,
    summary,
    url,
    source: feed.name,
    publishedAt: published,
    image: image?.startsWith('https://') ? image : undefined,
    categories: categorize({ title: t, summary }, (feed.categories ?? []) as NewsCategory[]),
    tags: [],
  };
}

export class NewsService {
  private cache = new SwrCache(50);
  constructor(private feeds: FeedConfig[], private fetchFn: Fetch = fetch, private entities: () => Array<{ id: string; names: string[] }> = () => []) {}

  get configured(): boolean {
    return this.feeds.length > 0;
  }

  async all(): Promise<NewsItem[]> {
    return this.cache.get('all', { ttlMs: 5 * 60_000, staleTtlMs: 60 * 60_000 }, async () => {
      const results = await Promise.all(this.feeds.map(async (f) => {
        try {
          const res = await this.fetchFn(f.url, { headers: { 'user-agent': 'UltimateFootballApp/1.0 (+news aggregator)' } });
          if (!res.ok) return [];
          return parseFeed(await res.text(), f);
        } catch {
          return [];
        }
      }));
      const ents = this.entities();
      return results.flat().map((n) => ({ ...n, tags: tagEntities(n, ents) }));
    });
  }

  async feed(opts: { tags?: string[]; categories?: NewsCategory[]; limit?: number }): Promise<NewsItem[]> {
    let items = await this.all();
    if (opts.categories?.length && !opts.tags?.length) items = items.filter((n) => n.categories.some((c) => opts.categories!.includes(c)));
    return rankNews(items, { tags: opts.tags ?? [], categories: opts.categories ?? [] }).slice(0, opts.limit ?? 50);
  }
}
