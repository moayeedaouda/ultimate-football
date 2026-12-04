import { fold } from './text';
import type { AvailabilityRecord, AvailabilityStatus, BirthdayEntry, Lineup, NewsCluster, NewsItem, Player, TeamRef, Transfer } from './types';

// ---------------------------------------------------------------------------
// Skador och tillgänglighet (Injury Radar)
// ---------------------------------------------------------------------------

export const AVAILABILITY_LABELS: Record<AvailabilityStatus, string> = {
  injured: 'Skadad / saknas',
  reported: 'Rapporterad skada (ej bekräftad)',
  doubtful: 'Osäker inför matchen',
  suspended: 'Avstängd',
  'back-training': 'Tillbaka i träning',
  'back-squad': 'Tillbaka i matchtruppen',
};

/**
 * Härleder "tillbaka i matchtruppen": en spelare som stod på frånvarolistan och sedan finns i en
 * publicerad startelva eller avbytarbänk. Det är en verifierbar uppgift (truppen är publicerad).
 * Spelaren tas bort ur frånvarolistan och får en ny post med källa "publicerad trupp".
 */
export function applyLineups(records: AvailabilityRecord[], lineups: Array<{ lineup: Lineup; fixtureId: string; kickoff: string }>, now = Date.now()): AvailabilityRecord[] {
  const out: AvailabilityRecord[] = [];
  for (const r of records) {
    const back = lineups.find((l) =>
      Date.parse(l.kickoff) >= Date.parse(r.since ?? r.fixture?.kickoff ?? r.updatedAt) - 60_000 &&
      l.fixtureId !== r.fixture?.id &&
      [...l.lineup.startXI, ...l.lineup.substitutes].some((p) => p.player.id === r.player.id),
    );
    if (back && (r.status === 'injured' || r.status === 'doubtful' || r.status === 'reported' || r.status === 'suspended' || r.status === 'back-training')) {
      const started = back.lineup.startXI.some((p) => p.player.id === r.player.id);
      out.push({
        ...r,
        id: `${r.id}:back`,
        status: 'back-squad',
        reason: started ? 'I startelvan' : 'På avbytarbänken',
        fixture: { id: back.fixtureId, kickoff: back.kickoff },
        updatedAt: new Date(now).toISOString(),
        source: { name: 'Publicerad matchtrupp', kind: 'derived' },
      });
    } else out.push(r);
  }
  return out;
}

/**
 * Rapporterade skador ur nyheter. Blir ALDRIG "bekräftad" – status är alltid 'reported'
 * med länk till artikeln, så att ett rykte inte omvandlas till fakta.
 */
export function reportedInjuriesFromNews(news: NewsItem[], players: Array<{ id: string; name: string; team?: TeamRef }>): AvailabilityRecord[] {
  const out: AvailabilityRecord[] = [];
  for (const n of news) {
    if (!n.categories.includes('injuries')) continue;
    for (const p of players) {
      if (!n.tags.includes(p.id)) continue;
      out.push({
        id: `news:${n.id}:${p.id}`,
        player: { id: p.id, name: p.name },
        team: p.team,
        status: n.status === 'confirmed' ? 'injured' : 'reported',
        reason: n.title,
        updatedAt: n.updatedAt ?? n.publishedAt,
        source: { name: n.source, kind: n.sourceKind === 'official' ? 'official' : 'media', url: n.url },
      });
    }
  }
  return out;
}

const STATUS_ORDER: AvailabilityStatus[] = ['injured', 'suspended', 'doubtful', 'reported', 'back-training', 'back-squad'];

/** Injury Radar: samlad vy för valda lag, sorterad efter status och aktualitet. Dubbletter per spelare slås ihop (mest säkra källan vinner). */
export function injuryRadar(records: AvailabilityRecord[]): Array<{ team: TeamRef | undefined; records: AvailabilityRecord[] }> {
  const rank = (r: AvailabilityRecord) => (r.source.kind === 'official' ? 0 : r.source.kind === 'provider' ? 1 : r.source.kind === 'derived' ? 2 : 3);
  const byPlayer = new Map<string, AvailabilityRecord>();
  for (const r of records) {
    const prev = byPlayer.get(r.player.id);
    const newer = prev && Date.parse(r.updatedAt) > Date.parse(prev.updatedAt) + 3_600_000;
    if (!prev || r.status === 'back-squad' || (prev.status !== 'back-squad' && (rank(r) < rank(prev) || newer))) byPlayer.set(r.player.id, r);
  }
  const groups = new Map<string, { team: TeamRef | undefined; records: AvailabilityRecord[] }>();
  for (const r of byPlayer.values()) {
    const k = r.team?.id ?? '-';
    const g = groups.get(k) ?? { team: r.team, records: [] };
    g.records.push(r);
    groups.set(k, g);
  }
  for (const g of groups.values()) g.records.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.player.name.localeCompare(b.player.name));
  return [...groups.values()];
}

/** Förändringar mellan två hämtningar – underlag för notiser "skadad" / "tillbaka". */
export function diffAvailability(prev: AvailabilityRecord[], next: AvailabilityRecord[]): Array<{ kind: 'new' | 'returned' | 'changed'; record: AvailabilityRecord }> {
  const p = new Map(prev.map((r) => [r.player.id, r]));
  const n = new Map(next.map((r) => [r.player.id, r]));
  const out: Array<{ kind: 'new' | 'returned' | 'changed'; record: AvailabilityRecord }> = [];
  for (const [id, r] of n) {
    const old = p.get(id);
    if (!old) out.push({ kind: r.status === 'back-squad' || r.status === 'back-training' ? 'returned' : 'new', record: r });
    else if (old.status !== r.status) out.push({ kind: r.status === 'back-squad' || r.status === 'back-training' ? 'returned' : 'changed', record: r });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Transfer Radar
// ---------------------------------------------------------------------------

export interface TransferRadar {
  /** Genomförda övergångar enligt datakälla. */
  confirmed: Transfer[];
  /** Officiella besked (nyheter från officiella källor eller med officiell formulering). */
  official: NewsItem[];
  /** Uppgifter i media – ej bekräftade. */
  reports: NewsItem[];
  /** Rykten – tydligt märkta. */
  rumours: NewsItem[];
}

export function transferRadar(confirmed: Transfer[], news: NewsItem[], opts: { teamIds?: string[]; sinceDays?: number; now?: number } = {}): TransferRadar {
  const now = opts.now ?? Date.now();
  const since = now - (opts.sinceDays ?? 120) * 86_400_000;
  const teamOk = (t: Transfer) => !opts.teamIds?.length || [t.from?.id, t.to?.id].some((id) => id && opts.teamIds!.includes(id));
  const seen = new Set<string>();
  const conf = confirmed
    .filter((t) => teamOk(t) && (!t.date || Date.parse(t.date) >= since))
    .filter((t) => {
      const k = `${t.player.id}|${t.date}|${t.to?.id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const tnews = news.filter((n) => n.categories.includes('transfers') && Date.parse(n.publishedAt) >= since && (!opts.teamIds?.length || n.tags.some((t) => opts.teamIds!.includes(t))));
  return {
    confirmed: conf,
    official: tnews.filter((n) => n.status === 'confirmed'),
    reports: tnews.filter((n) => (n.status ?? 'report') === 'report'),
    rumours: tnews.filter((n) => n.status === 'rumour'),
  };
}

// ---------------------------------------------------------------------------
// Födelsedagar
// ---------------------------------------------------------------------------

/** Spelare som fyller år från och med `from` och `days` dagar framåt. Endast spelare med känt födelsedatum. */
export function upcomingBirthdays(players: Player[], from: Date, days: number): BirthdayEntry[] {
  const out: BirthdayEntry[] = [];
  const seen = new Set<string>();
  const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  for (const p of players) {
    if (!p.birthDate || !/^\d{4}-\d{2}-\d{2}/.test(p.birthDate) || seen.has(p.id)) continue;
    seen.add(p.id);
    const [y, m, d] = p.birthDate.slice(0, 10).split('-').map(Number) as [number, number, number];
    for (let i = 0; i < days; i++) {
      const day = new Date(start + i * 86_400_000);
      const dm = day.getUTCMonth() + 1, dd = day.getUTCDate();
      // 29 februari firas 28 februari icke-skottår.
      const leapFix = m === 2 && d === 29 && dm === 2 && dd === 28 && new Date(Date.UTC(day.getUTCFullYear(), 1, 29)).getUTCMonth() !== 1;
      if ((dm === m && dd === d) || leapFix) {
        out.push({
          player: { id: p.id, name: p.name, photo: p.photo, nationality: p.nationality, position: p.position },
          team: p.team, birthDate: p.birthDate.slice(0, 10), date: day.toISOString().slice(0, 10), turns: day.getUTCFullYear() - y,
        });
        break;
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.player.name.localeCompare(b.player.name));
}

// ---------------------------------------------------------------------------
// Nyheter kopplade till en match
// ---------------------------------------------------------------------------

export function newsForMatch(clusters: NewsCluster[], teamIds: string[], teamNames: string[]): NewsCluster[] {
  const names = teamNames.map((n) => fold(n));
  return clusters.filter((c) => c.tags.some((t) => teamIds.includes(t)) || names.some((n) => fold(c.headline).includes(n))).slice(0, 10);
}
