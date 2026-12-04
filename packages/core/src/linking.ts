import type { Fixture, ProviderId } from './types';
import { FINISHED_STATUSES, LIVE_STATUSES } from './types';
import { clubKey, fold } from './text';

/**
 * Gemensamt datalager: kopplar ihop samma match/lag från olika leverantörer.
 *
 * En match identifieras oberoende av leverantör av datum (UTC) + normaliserade lagnamn.
 * Lagnamn skiljer sig ofta ("Manchester City FC" / "Man City"), så nyckeln bygger på
 * clubKey (utan FC/AFC/förkortningar) och jämförs även med token-överlapp.
 */
export function teamKey(name: string): string {
  return clubKey(name);
}

export function sameTeam(a: string, b: string): boolean {
  const ka = teamKey(a), kb = teamKey(b);
  if (ka === kb) return true;
  if (ka.length >= 4 && kb.length >= 4 && (ka.includes(kb) || kb.includes(ka))) return true;
  const ta = new Set(fold(a).split(/[^a-z0-9]+/).filter((t) => t.length >= 4));
  const tb = fold(b).split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
  return tb.some((t) => ta.has(t) && !COMMON.has(t));
}

const COMMON = new Set(['united', 'city', 'club', 'sporting', 'athletic', 'real', 'football', 'calcio', 'town', 'rovers', 'county']);

export function fixtureKey(f: Pick<Fixture, 'kickoff' | 'home' | 'away'>): string {
  return `${f.kickoff.slice(0, 10)}|${teamKey(f.home.name)}|${teamKey(f.away.name)}`;
}

/** Samma match? Samma dag (±1 dygn för tidszonsskillnader) och båda lagen matchar. */
export function sameFixture(a: Pick<Fixture, 'kickoff' | 'home' | 'away'>, b: Pick<Fixture, 'kickoff' | 'home' | 'away'>): boolean {
  if (Math.abs(Date.parse(a.kickoff) - Date.parse(b.kickoff)) > 26 * 3_600_000) return false;
  return sameTeam(a.home.name, b.home.name) && sameTeam(a.away.name, b.away.name);
}

export interface FixtureConflict {
  field: 'score' | 'status' | 'kickoff';
  values: Array<{ provider: ProviderId; value: string }>;
}

export type LinkedFixture = Fixture & {
  /** Samma match hos andra leverantörer. */
  alternates?: Array<{ provider: ProviderId; id: string }>;
  /** Motstridiga uppgifter mellan källor – visas för användaren i stället för att tyst välja en. */
  conflicts?: FixtureConflict[];
  provider?: ProviderId;
};

/**
 * Slår ihop matchlistor från flera källor. Den första listan är primär. Matcher som bara finns
 * hos en sekundär källa läggs till (täckning), dubbletter slås ihop, och om källorna är oense om
 * ett slutresultat eller avsparkstid flaggas det som en konflikt.
 */
export function reconcileFixtures(lists: Array<{ provider: ProviderId; fixtures: Fixture[] }>): LinkedFixture[] {
  const out: LinkedFixture[] = [];
  for (const { provider, fixtures } of lists) {
    for (const f of fixtures) {
      const existing = out.find((x) => sameFixture(x, f));
      if (!existing) {
        out.push({ ...f, provider });
        continue;
      }
      existing.alternates = [...(existing.alternates ?? []), { provider, id: f.id }];
      const conflicts: FixtureConflict[] = [];
      const done = (x: Fixture) => FINISHED_STATUSES.has(x.status);
      if (done(existing) && done(f) && (existing.score.home !== f.score.home || existing.score.away !== f.score.away)) {
        conflicts.push({ field: 'score', values: [
          { provider: existing.provider!, value: `${existing.score.home}–${existing.score.away}` },
          { provider, value: `${f.score.home}–${f.score.away}` },
        ] });
      }
      if (existing.timeKnown && f.timeKnown && !LIVE_STATUSES.has(existing.status) && Math.abs(Date.parse(existing.kickoff) - Date.parse(f.kickoff)) >= 30 * 60_000) {
        conflicts.push({ field: 'kickoff', values: [{ provider: existing.provider!, value: existing.kickoff }, { provider, value: f.kickoff }] });
      }
      if (conflicts.length) existing.conflicts = [...(existing.conflicts ?? []), ...conflicts];
    }
  }
  return out;
}
