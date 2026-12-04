import type { NewsCategory, NewsItem } from './types';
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
