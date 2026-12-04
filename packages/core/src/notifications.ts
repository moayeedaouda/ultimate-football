import type { AvailabilityRecord, BirthdayEntry, Broadcast, Fixture, MatchEvent, NewsCluster, Transfer } from './types';
import type { PlayerRating } from './ratings';
import { FINISHED_STATUSES, LIVE_STATUSES } from './types';

export type AlertType = 'kickoff' | 'goal' | 'halftime' | 'fulltime' | 'red-card' | 'lineups' | 'penalty-missed' | 'var' | 'transfer' | 'player-performance'
  | 'injury' | 'return' | 'news' | 'tv' | 'birthday' | 'next-match';

export interface Alert {
  /** Deterministisk nyckel – samma händelse ger alltid samma nyckel (för dedup). */
  key: string;
  type: AlertType;
  fixtureId?: string;
  teamIds: string[];
  playerIds: string[];
  competitionId?: string;
  title: string;
  body: string;
}

export interface MatchSnapshot {
  fixture: Fixture;
  events?: MatchEvent[];
  hasLineups?: boolean;
}

/**
 * Jämför två ögonblicksbilder av en match och returnerar nya händelser att notifiera om.
 * Mål upptäcks via händelselistan när den finns; annars via ändrat resultat (och då med
 * en nyckel baserad på ställningen så att ett återkallat VAR-mål inte ger dubbletter).
 */
export function diffSnapshots(prev: MatchSnapshot | undefined, next: MatchSnapshot): Alert[] {
  const f = next.fixture;
  const out: Alert[] = [];
  const teams = [f.home.id, f.away.id];
  const label = `${f.home.name} – ${f.away.name}`;
  const score = `${f.score.home ?? 0}–${f.score.away ?? 0}`;
  const base = { fixtureId: f.id, teamIds: teams, competitionId: f.competition.id };
  const ps = prev?.fixture.status;

  if (next.hasLineups && !prev?.hasLineups) {
    out.push({ ...base, playerIds: [], key: `${f.id}:lineups`, type: 'lineups', title: 'Startelvor klara', body: label });
  }
  // Endast vid observerad övergång schemalagd → live, så att en omstart mitt i en match inte ger falska avsparksnotiser.
  if (LIVE_STATUSES.has(f.status) && ps === 'scheduled') {
    out.push({ ...base, playerIds: [], key: `${f.id}:kickoff`, type: 'kickoff', title: 'Avspark', body: label });
  }
  if (f.status === 'halftime' && ps !== 'halftime') {
    out.push({ ...base, playerIds: [], key: `${f.id}:ht`, type: 'halftime', title: `Halvtid ${score}`, body: label });
  }
  if (FINISHED_STATUSES.has(f.status) && (ps === undefined || !FINISHED_STATUSES.has(ps))) {
    // Skicka inte slutresultat för matcher vi aldrig sett live (t.ex. första hämtningen efter omstart).
    if (ps !== undefined) out.push({ ...base, playerIds: [], key: `${f.id}:ft`, type: 'fulltime', title: `Slut: ${score}`, body: label });
  }

  if (next.events) {
    const seen = new Set((prev?.events ?? []).map((e) => e.id));
    for (const e of next.events) {
      if (seen.has(e.id) || !prev) continue;
      const who = e.player?.name ?? '';
      const minute = `${e.minute}${e.extraMinute ? `+${e.extraMinute}` : ''}'`;
      const pid = e.player ? [e.player.id] : [];
      if (e.type === 'goal' || e.type === 'penalty-goal' || e.type === 'own-goal') {
        const suffix = e.type === 'own-goal' ? ' (självmål)' : e.type === 'penalty-goal' ? ' (straff)' : '';
        out.push({ ...base, playerIds: pid, key: `${f.id}:ev:${e.id}`, type: 'goal', title: `MÅL! ${label} ${score}`, body: `${minute} ${who}${suffix}` });
      } else if (e.type === 'red' || e.type === 'second-yellow') {
        out.push({ ...base, playerIds: pid, key: `${f.id}:ev:${e.id}`, type: 'red-card', title: `Rött kort – ${label}`, body: `${minute} ${who}` });
      } else if (e.type === 'missed-penalty') {
        out.push({ ...base, playerIds: pid, key: `${f.id}:ev:${e.id}`, type: 'penalty-missed', title: `Missad straff – ${label}`, body: `${minute} ${who}` });
      }
    }
  } else if (prev && LIVE_STATUSES.has(f.status)) {
    const ph = prev.fixture.score.home ?? 0, pa = prev.fixture.score.away ?? 0;
    const nh = f.score.home ?? 0, na = f.score.away ?? 0;
    if (nh + na > ph + pa) {
      out.push({ ...base, playerIds: [], key: `${f.id}:score:${nh}-${na}`, type: 'goal', title: `MÅL! ${label} ${score}`, body: f.minute ? `${f.minute}'` : '' });
    }
  }
  return out;
}

export interface NotificationPrefs {
  /** Global av/på per typ. */
  types: Partial<Record<AlertType, boolean>>;
  /** Per-entitet override: t.ex. { 'team:42': { goal: true, kickoff: false } } */
  overrides: Record<string, Partial<Record<AlertType, boolean>>>;
  followedTeams: string[];
  followedPlayers: string[];
  followedCompetitions: string[];
  /** Tyst period i lokal tid, t.ex. { from: 23, to: 7 }. */
  quietHours?: { from: number; to: number; tzOffsetMinutes: number };
}

export const DEFAULT_ALERT_TYPES: Record<AlertType, boolean> = {
  kickoff: true, goal: true, halftime: false, fulltime: true, 'red-card': true, lineups: true,
  'penalty-missed': false, var: false, transfer: true, 'player-performance': false,
  injury: true, return: true, news: false, tv: true, birthday: false, 'next-match': true,
};

export const ALERT_LABELS: Record<AlertType, string> = {
  kickoff: 'Matchstart', goal: 'Mål', halftime: 'Halvtid', fulltime: 'Slutresultat', 'red-card': 'Rött kort', lineups: 'Startelva publicerad',
  'penalty-missed': 'Missad straff', var: 'VAR', transfer: 'Övergång bekräftad', 'player-performance': 'Matchbetyg',
  injury: 'Spelare skadad', return: 'Spelare tillbaka', news: 'Ny artikel', tv: 'Matchen visas på TV', birthday: 'Födelsedag', 'next-match': 'Nästa match',
};

// --- Notiser utanför själva matchen. Nycklarna är deterministiska så att dedup fungerar. ---

export function availabilityAlerts(changes: Array<{ kind: 'new' | 'returned' | 'changed'; record: AvailabilityRecord }>): Alert[] {
  return changes
    .filter((c) => c.record.status !== 'reported') // Rapporterade (obekräftade) skador skickas inte som notis.
    .map(({ kind, record: r }) => ({
      key: `avail:${r.player.id}:${r.status}:${r.fixture?.id ?? r.since ?? ''}`,
      type: kind === 'returned' ? 'return' as const : 'injury' as const,
      teamIds: r.team ? [r.team.id] : [],
      playerIds: [r.player.id],
      title: kind === 'returned' ? `${r.player.name} är tillbaka` : r.status === 'suspended' ? `${r.player.name} avstängd` : r.status === 'doubtful' ? `${r.player.name} osäker` : `${r.player.name} saknas`,
      body: `${r.reason ?? ''} · Källa: ${r.source.name}`.replace(/^ · /, ''),
    }));
}

export function transferAlerts(transfers: Transfer[]): Alert[] {
  return transfers.filter((t) => t.status === 'confirmed').map((t) => ({
    key: `transfer:${t.id}`, type: 'transfer' as const,
    teamIds: [t.from?.id, t.to?.id].filter((x): x is string => !!x), playerIds: [t.player.id],
    title: `Klart: ${t.player.name} till ${t.to?.name ?? 'ny klubb'}`,
    body: `${t.from ? `Från ${t.from.name}. ` : ''}${t.type ?? ''} · Källa: ${t.source.name}`,
  }));
}

/** En notis per nyhetskluster (inte per artikel) – så att samma nyhet från flera källor inte ger dubbletter. */
export function newsAlerts(clusters: NewsCluster[], teamIds: string[]): Alert[] {
  return clusters.filter((c) => c.tags.some((t) => teamIds.includes(t))).map((c) => ({
    key: `news:${c.id}`, type: 'news' as const, teamIds: c.tags, playerIds: c.tags,
    title: `${c.status === 'rumour' ? 'Rykte: ' : ''}${c.headline}`,
    body: `${c.sources.slice(0, 3).join(', ')}${c.status === 'rumour' ? ' · Ej bekräftat' : ''}`,
  }));
}

export function tvAlerts(broadcasts: Broadcast[], fixtures: Fixture[]): Alert[] {
  const out: Alert[] = [];
  const seen = new Set<string>();
  for (const b of broadcasts) {
    if (b.status !== 'confirmed' || !b.fixtureId || seen.has(b.fixtureId)) continue;
    const f = fixtures.find((x) => x.id === b.fixtureId);
    if (!f) continue;
    seen.add(b.fixtureId);
    const others = broadcasts.filter((x) => x.fixtureId === b.fixtureId && x.status === 'confirmed').map((x) => x.channel.name);
    out.push({
      key: `tv:${f.id}`, type: 'tv', fixtureId: f.id, teamIds: [f.home.id, f.away.id], playerIds: [], competitionId: f.competition.id,
      title: `${f.home.name} – ${f.away.name} på TV`, body: `${[...new Set(others)].join(', ')} · Källa: ${b.source.name}`,
    });
  }
  return out;
}

export function birthdayAlerts(entries: BirthdayEntry[], day: string): Alert[] {
  return entries.filter((e) => e.date === day).map((e) => ({
    key: `bday:${e.player.id}:${e.date}`, type: 'birthday' as const, teamIds: e.team ? [e.team.id] : [], playerIds: [e.player.id],
    title: `${e.player.name} fyller ${e.turns} idag`, body: e.team?.name ?? '',
  }));
}

/** Påminnelse när ett följt lag spelar inom `withinH` timmar. */
export function nextMatchAlerts(fixtures: Fixture[], now = Date.now(), withinH = 24): Alert[] {
  return fixtures.filter((f) => f.status === 'scheduled' && f.timeKnown && Date.parse(f.kickoff) > now && Date.parse(f.kickoff) - now <= withinH * 3_600_000).map((f) => ({
    key: `next:${f.id}`, type: 'next-match' as const, fixtureId: f.id, teamIds: [f.home.id, f.away.id], playerIds: [], competitionId: f.competition.id,
    title: `Nästa match: ${f.home.name} – ${f.away.name}`,
    body: `${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(f.kickoff))} · ${f.competition.name}`,
  }));
}

export function ratingAlerts(fixture: Fixture, ratings: PlayerRating[]): Alert[] {
  return ratings.filter((r) => r.rating !== null).map((r) => ({
    key: `rating:${fixture.id}:${r.playerId}`, type: 'player-performance' as const, fixtureId: fixture.id, teamIds: [], playerIds: [r.playerId],
    title: `${r.name}: betyg ${r.rating!.toFixed(1)}`,
    body: `${fixture.home.name} ${fixture.score.home}–${fixture.score.away} ${fixture.away.name}${r.factors[0] ? ` · ${r.factors[0].label}: ${r.factors[0].detail}` : ''}`,
  }));
}

/** Avgör om en användare ska få en viss notis enligt sina inställningar. */
export function shouldNotify(alert: Alert, prefs: NotificationPrefs, now = new Date()): boolean {
  const entityKeys = [
    ...alert.teamIds.filter((t) => prefs.followedTeams.includes(t)).map((t) => `team:${t}`),
    ...alert.playerIds.filter((p) => prefs.followedPlayers.includes(p)).map((p) => `player:${p}`),
    ...(alert.competitionId && prefs.followedCompetitions.includes(alert.competitionId) ? [`competition:${alert.competitionId}`] : []),
  ];
  if (entityKeys.length === 0) return false;
  let enabled = prefs.types[alert.type] ?? DEFAULT_ALERT_TYPES[alert.type];
  // Mest specifika override vinner: spelare > lag > liga.
  const order = ['competition:', 'team:', 'player:'];
  for (const prefix of order) {
    for (const k of entityKeys.filter((x) => x.startsWith(prefix))) {
      const o = prefs.overrides[k]?.[alert.type];
      if (o !== undefined) enabled = o;
    }
  }
  if (!enabled) return false;
  if (prefs.quietHours && alert.type !== 'goal') {
    const local = new Date(now.getTime() + prefs.quietHours.tzOffsetMinutes * 60_000).getUTCHours();
    const { from, to } = prefs.quietHours;
    const quiet = from > to ? local >= from || local < to : local >= from && local < to;
    if (quiet) return false;
  }
  return true;
}

/** Dedup-minne med TTL: samma (användare, nyckel) skickas aldrig två gånger. */
export class DedupStore {
  private seen = new Map<string, number>();
  constructor(private ttlMs = 6 * 3_600_000) {}
  /** Returnerar true första gången, false för dubbletter. */
  claim(userId: string, key: string, now = Date.now()): boolean {
    const k = `${userId}|${key}`;
    const t = this.seen.get(k);
    if (t !== undefined && now - t < this.ttlMs) return false;
    this.seen.set(k, now);
    if (this.seen.size > 50_000) this.gc(now);
    return true;
  }
  private gc(now: number) {
    for (const [k, t] of this.seen) if (now - t >= this.ttlMs) this.seen.delete(k);
  }
}
