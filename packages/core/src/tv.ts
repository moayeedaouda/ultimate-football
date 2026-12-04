import { sameFixture, sameTeam } from './linking';
import { fold } from './text';
import type { Broadcast, BroadcastSource, Fixture, TvChannel } from './types';

/**
 * TV- och streamingguide.
 *
 * Sändningsuppgifter kommer ENDAST från:
 *  - officiella programtablåer i XMLTV-format (EPG) från kanaler/tablåleverantörer med licens,
 *  - leverantörers sändningsdata (t.ex. Sportmonks "TV stations"),
 *  - redaktionellt inlagda uppgifter som alltid har en källänk (rättighetsinnehavarens sida).
 *
 * Ingenting härleds från "vem som brukar sända ligan". Saknas uppgift visas "Sändning ej bekräftad".
 * Studiostart visas bara om tablån har ett separat studioprogram; kommentatorer/programledare
 * bara om tablån anger dem (XMLTV <credits>).
 */

export interface EpgProgramme {
  channelId: string;
  start: string;
  stop?: string;
  title: string;
  subTitle?: string;
  desc?: string;
  categories: string[];
  commentators: string[];
  presenters: string[];
  guests: string[];
  url?: string;
}

export interface EpgFeed {
  name: string;
  /** Om tablån kommer direkt från kanalen/rättighetsinnehavaren räknas sändningen som bekräftad. */
  official: boolean;
  url?: string;
  channels: TvChannel[];
  programmes: EpgProgramme[];
  fetchedAt: string;
}

const FOOTBALL_RE = /fotboll|football|soccer|allsvenskan|superettan|premier league|champions league|europa league|conference league|la liga|laliga|serie a|bundesliga|ligue 1|landskamp|vm-kval|em-kval|nations league|damallsvenskan/i;
const STUDIO_RE = /studio|inför|förhandsprogram|matchstudio|pre-?match|uppsnack|countdown/i;

/** Innehåller texten lagets namn (eller dess huvudord)? */
export function mentionsTeam(text: string, team: string): boolean {
  const t = ` ${fold(text).replace(/[^a-z0-9]+/g, ' ')} `;
  const name = fold(team).replace(/[^a-z0-9]+/g, ' ').trim();
  if (t.includes(` ${name} `)) return true;
  const words = name.split(' ').filter((w) => w.length >= 4 && !['united', 'city', 'club', 'football'].includes(w));
  return words.length > 0 && words.some((w) => t.includes(` ${w} `));
}

/** Delar "Arsenal - Chelsea" / "Arsenal–Chelsea" / "Arsenal vs Chelsea" ur en titel. */
export function splitMatchTitle(title: string): { home: string; away: string } | null {
  let core = title.trim();
  // Ta bort prefix som "Fotboll: Premier League:" så länge resten fortfarande innehåller en lagseparator.
  while (core.includes(':')) {
    const rest = core.slice(core.indexOf(':') + 1).trim();
    if (/\s(?:[-–—]|vs\.?|v)\s/i.test(rest)) core = rest;
    else break;
  }
  const m = core.match(/(.+?)\s+(?:[-–—]|vs\.?|v)\s+(.+?)(?:\s*[,(:|].*)?$/i);
  if (!m) return null;
  return { home: m[1]!.trim(), away: m[2]!.trim() };
}

function isFootball(p: EpgProgramme): boolean {
  return FOOTBALL_RE.test(`${p.title} ${p.subTitle ?? ''} ${p.categories.join(' ')} ${p.desc ?? ''}`);
}

/**
 * Kopplar tablåprogram till matcher. Ett program räknas som matchsändning om båda lagen nämns
 * och programmet startar högst 3 timmar före och högst 30 minuter efter avspark.
 */
export function matchEpgToFixtures(fixtures: Fixture[], feed: EpgFeed): Broadcast[] {
  const channels = new Map(feed.channels.map((c) => [c.id, c]));
  const source: BroadcastSource = { name: feed.name, kind: 'epg', url: feed.url, fetchedAt: feed.fetchedAt };
  const byChannel = new Map<string, EpgProgramme[]>();
  for (const p of feed.programmes) {
    const list = byChannel.get(p.channelId) ?? [];
    list.push(p);
    byChannel.set(p.channelId, list);
  }
  for (const list of byChannel.values()) list.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  const out: Broadcast[] = [];
  for (const p of feed.programmes) {
    if (!isFootball(p)) continue;
    const text = `${p.title} ${p.subTitle ?? ''} ${p.desc ?? ''}`;
    const start = Date.parse(p.start);
    const f = fixtures.find((x) => {
      const k = Date.parse(x.kickoff);
      return start >= k - 3 * 3_600_000 && start <= k + 30 * 60_000 && mentionsTeam(text, x.home.name) && mentionsTeam(text, x.away.name);
    });
    if (!f) continue;
    const channel = channels.get(p.channelId) ?? { id: p.channelId, name: p.channelId, kind: 'tv' as const, access: 'unknown' as const };
    // Separat studioprogram direkt före matchsändningen på samma kanal.
    const list = byChannel.get(p.channelId) ?? [];
    const idx = list.indexOf(p);
    const prev = idx > 0 ? list[idx - 1] : undefined;
    const studio = prev && STUDIO_RE.test(`${prev.title} ${prev.subTitle ?? ''}`) && prev.stop && Math.abs(Date.parse(prev.stop) - start) <= 5 * 60_000 && Date.parse(prev.start) >= start - 3 * 3_600_000
      ? prev
      : undefined;
    const studioInSame = !studio && STUDIO_RE.test(p.title) ? p : undefined;
    out.push({
      id: `epg:${p.channelId}:${p.start}:${f.id}`,
      fixtureId: f.id,
      match: { home: f.home.name, away: f.away.name, kickoff: f.kickoff, competition: f.competition.name },
      channel: { ...channel, url: channel.url },
      broadcastStart: studio?.start ?? p.start,
      broadcastEnd: p.stop,
      studioStart: studio?.start ?? studioInSame?.start,
      kickoff: f.kickoff,
      commentators: p.commentators.length ? p.commentators : undefined,
      presenters: [...(studio?.presenters ?? []), ...p.presenters].filter((x, i, a) => a.indexOf(x) === i).length ? [...(studio?.presenters ?? []), ...p.presenters].filter((x, i, a) => a.indexOf(x) === i) : undefined,
      experts: [...(studio?.guests ?? []), ...p.guests].filter((x, i, a) => a.indexOf(x) === i).length ? [...(studio?.guests ?? []), ...p.guests].filter((x, i, a) => a.indexOf(x) === i) : undefined,
      url: p.url,
      status: feed.official ? 'confirmed' : 'unconfirmed',
      source,
      title: [p.title, p.subTitle].filter(Boolean).join(' – '),
    });
  }
  return dedupeBroadcasts(out);
}

/** Redaktionellt inlagd sändning. Måste ha källänk – annars avvisas den. */
export interface EditorialBroadcast {
  home: string;
  away: string;
  kickoff: string;
  channel: TvChannel;
  broadcastStart?: string;
  studioStart?: string;
  commentators?: string[];
  presenters?: string[];
  experts?: string[];
  url?: string;
  sourceUrl: string;
  sourceName: string;
  verifiedAt: string;
}

export function validateEditorial(e: Partial<EditorialBroadcast>): string[] {
  const errs: string[] = [];
  if (!e.home || !e.away) errs.push('Lag saknas');
  if (!e.kickoff || Number.isNaN(Date.parse(e.kickoff))) errs.push('Ogiltig avsparkstid');
  if (!e.channel?.name) errs.push('Kanal saknas');
  if (!e.sourceUrl || !/^https:\/\//.test(e.sourceUrl)) errs.push('Källänk (https) krävs');
  if (!e.sourceName) errs.push('Källans namn krävs');
  if (!e.verifiedAt) errs.push('Verifieringsdatum krävs');
  if (e.url && !/^https:\/\//.test(e.url)) errs.push('Matchlänken måste vara https');
  return errs;
}

export function editorialToBroadcasts(fixtures: Fixture[], entries: EditorialBroadcast[]): Broadcast[] {
  return entries.filter((e) => validateEditorial(e).length === 0).map((e) => {
    const f = fixtures.find((x) => sameFixture(x, { kickoff: e.kickoff, home: { id: '', name: e.home }, away: { id: '', name: e.away } }));
    return {
      id: `ed:${e.channel.id}:${e.kickoff}:${e.home}:${e.away}`,
      fixtureId: f?.id,
      match: { home: f?.home.name ?? e.home, away: f?.away.name ?? e.away, kickoff: f?.kickoff ?? e.kickoff, competition: f?.competition.name },
      channel: e.channel,
      broadcastStart: e.broadcastStart,
      studioStart: e.studioStart,
      kickoff: f?.kickoff ?? e.kickoff,
      commentators: e.commentators?.length ? e.commentators : undefined,
      presenters: e.presenters?.length ? e.presenters : undefined,
      experts: e.experts?.length ? e.experts : undefined,
      url: e.url,
      status: 'confirmed' as const,
      source: { name: e.sourceName, kind: 'editorial' as const, url: e.sourceUrl, fetchedAt: e.verifiedAt },
    };
  });
}

/** Samma kanal + samma match = en sändning; den med flest detaljer behålls. */
export function dedupeBroadcasts(list: Broadcast[]): Broadcast[] {
  const best = new Map<string, Broadcast>();
  const score = (b: Broadcast) => (b.status === 'confirmed' ? 10 : 0) + (b.commentators?.length ?? 0) + (b.studioStart ? 1 : 0) + (b.url ? 1 : 0);
  for (const b of list) {
    const k = `${fold(b.channel.name)}|${b.fixtureId ?? `${fold(b.match.home)}-${fold(b.match.away)}-${b.kickoff?.slice(0, 10)}`}`;
    const prev = best.get(k);
    if (!prev || score(b) > score(prev)) best.set(k, b);
  }
  return [...best.values()];
}

export interface TvGuideEntry {
  fixture: Fixture;
  broadcasts: Broadcast[];
  /** 'confirmed' om minst en bekräftad sändning, 'unconfirmed' om bara obekräftade, 'unknown' om inga uppgifter. */
  status: 'confirmed' | 'unconfirmed' | 'unknown';
}

export function tvGuide(fixtures: Fixture[], broadcasts: Broadcast[], opts: { onlyBroadcast?: boolean; channelIds?: string[]; freeOnly?: boolean } = {}): TvGuideEntry[] {
  const entries = fixtures.map((f) => {
    let b = broadcasts.filter((x) => x.fixtureId === f.id);
    if (opts.channelIds?.length) b = b.filter((x) => opts.channelIds!.includes(x.channel.id));
    if (opts.freeOnly) b = b.filter((x) => x.channel.access === 'free');
    b.sort((x, y) => Date.parse(x.broadcastStart ?? x.kickoff ?? '') - Date.parse(y.broadcastStart ?? y.kickoff ?? ''));
    const status: TvGuideEntry['status'] = b.some((x) => x.status === 'confirmed') ? 'confirmed' : b.length ? 'unconfirmed' : 'unknown';
    return { fixture: f, broadcasts: b, status };
  });
  return (opts.onlyBroadcast || opts.channelIds?.length || opts.freeOnly ? entries.filter((e) => e.broadcasts.length) : entries)
    .sort((a, b) => Date.parse(a.broadcasts[0]?.broadcastStart ?? a.fixture.kickoff) - Date.parse(b.broadcasts[0]?.broadcastStart ?? b.fixture.kickoff));
}

/** "Var kan jag se matchen?" – sök på lag eller "Lag A – Lag B". */
export function whereToWatch(query: string, fixtures: Fixture[], broadcasts: Broadcast[]): TvGuideEntry[] {
  const q = query.trim();
  if (q.length < 2) return [];
  const pair = splitMatchTitle(q);
  const hits = fixtures.filter((f) => {
    if (pair) return (sameTeam(f.home.name, pair.home) && sameTeam(f.away.name, pair.away)) || (sameTeam(f.home.name, pair.away) && sameTeam(f.away.name, pair.home));
    return mentionsTeam(q, f.home.name) || mentionsTeam(q, f.away.name) || fold(`${f.home.name} ${f.away.name}`).includes(fold(q));
  });
  return tvGuide(hits, broadcasts).sort((a, b) => Date.parse(a.fixture.kickoff) - Date.parse(b.fixture.kickoff));
}
