import type { NewsCategory, NewsCluster, NewsItem, NewsSourceKind, NewsStatus } from './types';
import { fold } from './text';

export const MAX_SUMMARY_CHARS = 280;

/** Rensar HTML och kortar utdrag – vi visar aldrig hela upphovsrättsskyddade artiklar. */
export function cleanSummary(html: string | undefined): string | undefined {
  if (!html) return undefined;
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  if (text.length <= MAX_SUMMARY_CHARS) return text;
  const cut = text.slice(0, MAX_SUMMARY_CHARS);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), MAX_SUMMARY_CHARS - 40))}…`;
}

const RULES: Array<{ cat: NewsCategory; words: string[] }> = [
  { cat: 'transfers', words: ['transfer', 'signs', 'signing', 'värvar', 'värvning', 'klar för', 'lån', 'loan', 'övergång', 'kontrakt', 'contract', 'deal', 'bid', 'bud'] },
  { cat: 'managers', words: ['manager', 'tränare', 'head coach', 'sacked', 'sparkad', 'avgår', 'appointed', 'ny tränare', 'huvudtränare'] },
  { cat: 'injuries', words: ['injury', 'injured', 'skada', 'skadad', 'out for', 'borta i', 'hamstring', 'knee', 'korsband', 'ruled out'] },
  { cat: 'champions-league', words: ['champions league', 'ucl'] },
  { cat: 'allsvenskan', words: ['allsvenskan'] },
  { cat: 'premier-league', words: ['premier league'] },
  { cat: 'womens', words: ['damallsvenskan', 'women', "women's", 'damlandslaget', 'wsl', 'damfotboll', 'dam'] },
];

export function categorize(item: Pick<NewsItem, 'title' | 'summary'>, feedDefaults: NewsCategory[] = []): NewsCategory[] {
  const text = ` ${fold(`${item.title} ${item.summary ?? ''}`)} `;
  const cats = new Set<NewsCategory>(feedDefaults);
  for (const r of RULES) if (r.words.some((w) => text.includes(` ${fold(w)}`))) cats.add(r.cat);
  return [...cats];
}

/** Taggar entiteter (lag/ligor/spelare) som nämns i rubrik/utdrag. */
export function tagEntities(item: Pick<NewsItem, 'title' | 'summary'>, entities: Array<{ id: string; names: string[] }>): string[] {
  const text = ` ${fold(`${item.title} ${item.summary ?? ''}`)} `;
  return entities.filter((e) => e.names.some((n) => n.length >= 3 && text.includes(` ${fold(n)}`))).map((e) => e.id);
}

/** Personligt flöde: rangordnar efter relevans för följda entiteter och färskhet. */
export function rankNews(items: NewsItem[], follows: { tags: string[]; categories: NewsCategory[] }, now = Date.now()): NewsItem[] {
  const score = (n: NewsItem) => {
    const ageH = Math.max(0, (now - Date.parse(n.publishedAt)) / 3_600_000);
    const tagHits = n.tags.filter((t) => follows.tags.includes(t)).length;
    const catHits = n.categories.filter((c) => follows.categories.includes(c)).length;
    return tagHits * 10 + catHits * 3 - ageH * 0.25;
  };
  return dedupeNews(items).sort((a, b) => score(b) - score(a));
}

/** Tar bort dubbletter (samma URL eller nästan identisk rubrik från flera källor). */
export function dedupeNews(items: NewsItem[]): NewsItem[] {
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const n of [...items].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))) {
    const k1 = n.url.replace(/[?#].*$/, '');
    const k2 = fold(n.title).replace(/[^a-z0-9]/g, '').slice(0, 60);
    if (seen.has(k1) || seen.has(k2)) continue;
    seen.add(k1); seen.add(k2);
    out.push(n);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Bekräftat / uppgift / rykte
// ---------------------------------------------------------------------------

const RUMOUR_WORDS = [
  'rykte', 'ryktas', 'uppges', 'enligt uppgifter', 'ska vara nära', 'kan vara på väg', 'intresserad', 'intresse från', 'jagar', 'följer',
  'i samtal', 'förhandlar', 'kopplas till', 'spekulation', 'reportedly', 'rumour', 'rumor', 'linked with', 'linked to', 'set to', 'close to',
  'in talks', 'eyeing', 'considering', 'monitoring', 'interest in', 'could join', 'could leave', 'target', 'tracking', 'weighing up', 'according to',
];
const CONFIRMED_WORDS = [
  'officiellt', 'klart:', 'bekräftar', 'bekräftat', 'presenteras', 'skriver på', 'har skrivit', 'förlänger', 'meddelar', 'pressmeddelande',
  'official', 'confirmed', 'confirms', 'completes', 'has signed', 'signs new', 'announces', 'unveils', 'statement',
];

/**
 * Automatisk bedömning av en nyhets status. Officiella källor (klubb/liga/förbund) räknas som
 * bekräftade. Medienyheter räknas som "uppgift" om inte formuleringen tydligt är spekulativ
 * (rykte) eller tydligt hänvisar till ett officiellt besked. Bedömningen visas alltid med motivering.
 */
export function classifyNews(item: Pick<NewsItem, 'title' | 'summary'>, sourceKind: NewsSourceKind = 'media'): { status: NewsStatus; reason: string } {
  const text = ` ${fold(`${item.title} ${item.summary ?? ''}`)} `;
  const hit = (words: string[]) => words.find((w) => text.includes(fold(w)));
  if (sourceKind === 'official') return { status: 'confirmed', reason: 'Publicerat av officiell källa (klubb, liga eller förbund).' };
  const rumour = hit(RUMOUR_WORDS);
  if (rumour) return { status: 'rumour', reason: `Spekulativ formulering ("${rumour}") – ej bekräftat.` };
  const conf = hit(CONFIRMED_WORDS);
  if (conf) return { status: 'confirmed', reason: `Hänvisar till officiellt besked ("${conf}"), enligt ${sourceKind === 'agency' ? 'nyhetsbyrå' : 'media'}.` };
  return { status: 'report', reason: 'Uppgift i media – inte bekräftad av officiell källa.' };
}

// ---------------------------------------------------------------------------
// Gruppering av artiklar om samma händelse
// ---------------------------------------------------------------------------

const STOP = new Set(['och', 'att', 'det', 'som', 'en', 'ett', 'för', 'med', 'till', 'efter', 'inte', 'har', 'kan', 'ska', 'var', 'den', 'the', 'and', 'for', 'with', 'after', 'from', 'that', 'this', 'has', 'his', 'her', 'will', 'are', 'was', 'into', 'över', 'mot', 'vid', 'från', 'nya', 'new']);

export function titleTokens(title: string): Set<string> {
  return new Set(fold(title).split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP.has(t)));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}

const STATUS_RANK: Record<NewsStatus, number> = { rumour: 0, report: 1, confirmed: 2 };

/**
 * Grupperar artiklar som handlar om samma händelse: publicerade inom 48 h, och antingen mycket
 * lika rubriker, eller delad entitet (lag/spelare) plus tydligt överlappande rubrikord.
 */
export function clusterNews(items: NewsItem[], opts: { windowH?: number } = {}): NewsCluster[] {
  const windowMs = (opts.windowH ?? 48) * 3_600_000;
  const sorted = [...items].sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt));
  const clusters: Array<{ items: NewsItem[]; tokens: Set<string>; tags: Set<string> }> = [];
  for (const it of sorted) {
    const tok = titleTokens(it.title);
    let best: (typeof clusters)[number] | undefined;
    let bestScore = 0;
    for (const c of clusters) {
      const last = c.items[c.items.length - 1]!;
      if (Date.parse(it.publishedAt) - Date.parse(last.publishedAt) > windowMs) continue;
      if (c.items.some((x) => x.url === it.url)) { best = c; bestScore = 1; break; }
      const sim = jaccard(tok, c.tokens);
      const shared = it.tags.some((t) => c.tags.has(t));
      const score = sim >= 0.5 ? sim : shared && sim >= 0.25 ? sim + 0.1 : 0;
      if (score > bestScore) { best = c; bestScore = score; }
    }
    if (best) {
      if (!best.items.some((x) => x.url === it.url)) best.items.push(it);
      for (const t of tok) best.tokens.add(t);
      for (const t of it.tags) best.tags.add(t);
    } else clusters.push({ items: [it], tokens: tok, tags: new Set(it.tags) });
  }
  return clusters.map((c) => {
    const byTime = [...c.items].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    const status = c.items.reduce<NewsStatus>((acc, x) => (STATUS_RANK[x.status ?? 'report'] > STATUS_RANK[acc] ? x.status ?? 'report' : acc), 'rumour');
    // Rubrik: från officiell/bekräftad källa om sådan finns, annars den senaste.
    const lead = byTime.find((x) => x.status === 'confirmed') ?? byTime[0]!;
    const updated = byTime.map((x) => x.updatedAt ?? x.publishedAt).sort().reverse()[0]!;
    return {
      id: `c:${lead.id}`,
      headline: lead.title,
      items: byTime,
      sources: [...new Set(byTime.map((x) => x.source))],
      firstSeen: [...c.items].sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt))[0]!.publishedAt,
      updatedAt: updated,
      status,
      tags: [...c.tags],
      categories: [...new Set(c.items.flatMap((x) => x.categories))],
      image: byTime.find((x) => x.image)?.image,
    };
  }).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export interface NewsFilter {
  tags?: string[];
  categories?: NewsCategory[];
  statuses?: NewsStatus[];
  sources?: string[];
  query?: string;
}

export function filterNews<T extends Pick<NewsItem, 'tags' | 'categories' | 'status' | 'source' | 'title'>>(items: T[], f: NewsFilter): T[] {
  return items.filter((n) =>
    (!f.tags?.length || n.tags.some((t) => f.tags!.includes(t))) &&
    (!f.categories?.length || n.categories.some((c) => f.categories!.includes(c))) &&
    (!f.statuses?.length || f.statuses.includes(n.status ?? 'report')) &&
    (!f.sources?.length || f.sources.includes(n.source)) &&
    (!f.query || fold(n.title).includes(fold(f.query))),
  );
}
