import type { PlayerRating } from './ratings';
import type { Position, SeasonPlayerStats, TeamRef } from './types';

/**
 * Build Your XI – formationer, positionsroller, analys och delning.
 * Koordinater: x 0–100 (vänster→höger), y 0–100 (eget mål→motståndarmål).
 */

export type Role = 'GK' | 'LB' | 'CB' | 'RB' | 'LWB' | 'RWB' | 'DM' | 'CM' | 'LM' | 'RM' | 'AM' | 'LW' | 'RW' | 'ST';

export interface Slot { id: string; role: Role; x: number; y: number }

export const ROLE_LABELS: Record<Role, string> = {
  GK: 'Målvakt', LB: 'Vänsterback', CB: 'Mittback', RB: 'Högerback', LWB: 'Vänster wingback', RWB: 'Höger wingback',
  DM: 'Defensiv mittfältare', CM: 'Central mittfältare', LM: 'Vänstermittfältare', RM: 'Högermittfältare', AM: 'Offensiv mittfältare',
  LW: 'Vänsterytter', RW: 'Högerytter', ST: 'Anfallare',
};

/** Vilken grundposition (G/D/M/F) passar en roll, och hur väl (1 = naturlig, 0.5 = möjlig). */
export const ROLE_FIT: Record<Role, Partial<Record<Position, number>>> = {
  GK: { GK: 1 },
  LB: { DF: 1, MF: 0.5 }, RB: { DF: 1, MF: 0.5 }, CB: { DF: 1, MF: 0.4 },
  LWB: { DF: 0.9, MF: 0.8 }, RWB: { DF: 0.9, MF: 0.8 },
  DM: { MF: 1, DF: 0.7 }, CM: { MF: 1, DF: 0.4, FW: 0.4 }, LM: { MF: 1, FW: 0.7 }, RM: { MF: 1, FW: 0.7 },
  AM: { MF: 1, FW: 0.8 }, LW: { FW: 1, MF: 0.8 }, RW: { FW: 1, MF: 0.8 }, ST: { FW: 1, MF: 0.4 },
};

function row(y: number, roles: Role[], prefix: string): Slot[] {
  const n = roles.length;
  return roles.map((role, i) => ({ id: `${prefix}${i + 1}`, role, x: Math.round(((i + 1) / (n + 1)) * 100), y }));
}

const GK: Slot = { id: 'gk', role: 'GK', x: 50, y: 6 };

export const FORMATIONS: Record<string, Slot[]> = {
  '4-3-3': [GK, ...row(25, ['LB', 'CB', 'CB', 'RB'], 'd'), ...row(50, ['CM', 'CM', 'CM'], 'm'), ...row(78, ['LW', 'ST', 'RW'], 'f')],
  '4-4-2': [GK, ...row(25, ['LB', 'CB', 'CB', 'RB'], 'd'), ...row(52, ['LM', 'CM', 'CM', 'RM'], 'm'), ...row(80, ['ST', 'ST'], 'f')],
  '4-2-3-1': [GK, ...row(25, ['LB', 'CB', 'CB', 'RB'], 'd'), ...row(43, ['DM', 'DM'], 'dm'), ...row(63, ['LW', 'AM', 'RW'], 'am'), ...row(84, ['ST'], 'f')],
  '4-1-4-1': [GK, ...row(25, ['LB', 'CB', 'CB', 'RB'], 'd'), ...row(40, ['DM'], 'dm'), ...row(60, ['LM', 'CM', 'CM', 'RM'], 'm'), ...row(84, ['ST'], 'f')],
  '4-4-1-1': [GK, ...row(25, ['LB', 'CB', 'CB', 'RB'], 'd'), ...row(50, ['LM', 'CM', 'CM', 'RM'], 'm'), ...row(68, ['AM'], 'am'), ...row(85, ['ST'], 'f')],
  '4-3-1-2': [GK, ...row(25, ['LB', 'CB', 'CB', 'RB'], 'd'), ...row(46, ['CM', 'DM', 'CM'], 'm'), ...row(65, ['AM'], 'am'), ...row(84, ['ST', 'ST'], 'f')],
  '4-5-1': [GK, ...row(25, ['LB', 'CB', 'CB', 'RB'], 'd'), ...row(55, ['LM', 'CM', 'CM', 'CM', 'RM'], 'm'), ...row(84, ['ST'], 'f')],
  '3-5-2': [GK, ...row(24, ['CB', 'CB', 'CB'], 'd'), ...row(50, ['LWB', 'CM', 'DM', 'CM', 'RWB'], 'm'), ...row(80, ['ST', 'ST'], 'f')],
  '3-4-3': [GK, ...row(24, ['CB', 'CB', 'CB'], 'd'), ...row(50, ['LWB', 'CM', 'CM', 'RWB'], 'm'), ...row(80, ['LW', 'ST', 'RW'], 'f')],
  '3-4-2-1': [GK, ...row(24, ['CB', 'CB', 'CB'], 'd'), ...row(46, ['LWB', 'CM', 'CM', 'RWB'], 'm'), ...row(67, ['AM', 'AM'], 'am'), ...row(86, ['ST'], 'f')],
  '5-3-2': [GK, ...row(25, ['LWB', 'CB', 'CB', 'CB', 'RWB'], 'd'), ...row(52, ['CM', 'CM', 'CM'], 'm'), ...row(80, ['ST', 'ST'], 'f')],
  '5-4-1': [GK, ...row(25, ['LWB', 'CB', 'CB', 'CB', 'RWB'], 'd'), ...row(53, ['LM', 'CM', 'CM', 'RM'], 'm'), ...row(84, ['ST'], 'f')],
};

export interface XIPlayer {
  id: string;
  name: string;
  photo?: string;
  position?: Position;
  team?: TeamRef;
  nationality?: string;
  /** Underlag vid analys (om användaren valt från en säsong). */
  stats?: Pick<SeasonPlayerStats, 'minutes' | 'goals' | 'assists' | 'rating' | 'appearances' | 'season' | 'competitionId'>;
}

export type XIKind = 'dream' | 'league' | 'club' | 'national' | 'season' | 'rating' | 'week' | 'month';

export interface SavedXI {
  id: string;
  name: string;
  kind: XIKind;
  formation: string;
  /** slotId → spelare. */
  players: Record<string, XIPlayer>;
  bench?: XIPlayer[];
  /** T.ex. tävling/säsong/klubb som elvan avser. */
  scope?: { competitionId?: string; teamId?: string; season?: string; label?: string };
  createdAt: string;
  updatedAt: string;
  /** Genererad av appen (t.ex. veckans elva) – med källa och underlag. */
  generated?: { method: string; period?: string; source: string };
}

export function emptyXI(id: string, name: string, formation = '4-3-3', kind: XIKind = 'dream', now = new Date()): SavedXI {
  return { id, name, kind, formation, players: {}, createdAt: now.toISOString(), updatedAt: now.toISOString() };
}

/** Byt formation och behåll spelare i roller som passar bäst. */
export function changeFormation(xi: SavedXI, formation: string): SavedXI {
  const slots = FORMATIONS[formation];
  if (!slots) throw new Error(`Okänd formation ${formation}`);
  const old = FORMATIONS[xi.formation] ?? [];
  const pool = old.filter((s) => xi.players[s.id]).map((s) => ({ slot: s, player: xi.players[s.id]! }));
  const players: Record<string, XIPlayer> = {};
  const used = new Set<number>();
  // Två pass: först exakt samma roll, sedan närmaste position på planen.
  for (const pass of [0, 1]) {
    for (const s of slots) {
      if (players[s.id]) continue;
      let best = -1, bestD = Infinity;
      pool.forEach((p, i) => {
        if (used.has(i)) return;
        if (pass === 0 && p.slot.role !== s.role) return;
        if (pass === 1 && (s.role === 'GK') !== (p.slot.role === 'GK')) return;
        const d = Math.hypot(p.slot.x - s.x, p.slot.y - s.y);
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best >= 0) { used.add(best); players[s.id] = pool[best]!.player; }
    }
  }
  const bench = [...(xi.bench ?? []), ...pool.filter((_, i) => !used.has(i)).map((p) => p.player)];
  return { ...xi, formation, players, bench, updatedAt: new Date().toISOString() };
}

export function assign(xi: SavedXI, slotId: string, player: XIPlayer | null): SavedXI {
  const players = { ...xi.players };
  for (const [k, v] of Object.entries(players)) if (v.id === player?.id) delete players[k];
  if (player) players[slotId] = player;
  else delete players[slotId];
  return { ...xi, players, updatedAt: new Date().toISOString() };
}

export function swap(xi: SavedXI, a: string, b: string): SavedXI {
  const players = { ...xi.players };
  const pa = players[a], pb = players[b];
  if (pb) players[a] = pb; else delete players[a];
  if (pa) players[b] = pa; else delete players[b];
  return { ...xi, players, updatedAt: new Date().toISOString() };
}

export interface XIAnalysis {
  complete: boolean;
  filled: number;
  /** 0–100: hur väl spelarnas grundpositioner passar rollerna. */
  positionalFit: number | null;
  outOfPosition: Array<{ slotId: string; role: Role; player: string; position?: Position }>;
  unknownPosition: string[];
  lines: { defence: number; midfield: number; attack: number };
  clubs: Array<{ team: string; count: number }>;
  nationalities: Array<{ nationality: string; count: number }>;
  /** Summerad säsongsstatistik där underlag finns (aldrig gissad). */
  totals: { goals: number; assists: number; avgRating: number | null; withStats: number };
  strengths: string[];
  weaknesses: string[];
}

/** Deterministisk analys av en elva – grund för AI-analysen och visas även utan AI. */
export function analyzeXI(xi: SavedXI): XIAnalysis {
  const slots = FORMATIONS[xi.formation] ?? [];
  const filled = slots.filter((s) => xi.players[s.id]);
  const outOfPosition: XIAnalysis['outOfPosition'] = [];
  const unknownPosition: string[] = [];
  let fitSum = 0, fitN = 0;
  for (const s of filled) {
    const p = xi.players[s.id]!;
    if (!p.position) { unknownPosition.push(p.name); continue; }
    const fit = ROLE_FIT[s.role][p.position] ?? 0;
    fitSum += fit; fitN++;
    if (fit < 1) outOfPosition.push({ slotId: s.id, role: s.role, player: p.name, position: p.position });
  }
  const lineOf = (r: Role) => (r === 'GK' ? null : ['LB', 'CB', 'RB', 'LWB', 'RWB'].includes(r) ? 'defence' : ['ST', 'LW', 'RW'].includes(r) ? 'attack' : 'midfield');
  const lines = { defence: 0, midfield: 0, attack: 0 };
  for (const s of slots) { const l = lineOf(s.role); if (l) lines[l]++; }
  const count = <K extends string>(vals: Array<K | undefined>) => {
    const m = new Map<K, number>();
    for (const v of vals) if (v) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const ps = filled.map((s) => xi.players[s.id]!);
  const withStats = ps.filter((p) => p.stats);
  const rated = withStats.filter((p) => p.stats?.rating !== undefined);
  const totals = {
    goals: withStats.reduce((a, p) => a + (p.stats?.goals ?? 0), 0),
    assists: withStats.reduce((a, p) => a + (p.stats?.assists ?? 0), 0),
    avgRating: rated.length ? Math.round((rated.reduce((a, p) => a + p.stats!.rating!, 0) / rated.length) * 100) / 100 : null,
    withStats: withStats.length,
  };
  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const positionalFit = fitN ? Math.round((fitSum / fitN) * 100) : null;
  if (positionalFit !== null && positionalFit >= 95) strengths.push('Alla spelare står på naturliga positioner.');
  if (outOfPosition.length) weaknesses.push(`${outOfPosition.length} spelare utanför sin grundposition (${outOfPosition.map((o) => `${o.player} som ${ROLE_LABELS[o.role].toLowerCase()}`).join(', ')}).`);
  if (!slots.some((s) => s.role === 'DM') && lines.midfield <= 3 && lines.attack >= 3) weaknesses.push('Ingen renodlad defensiv mittfältare – kan bli sårbart i omställningar (tolkning).');
  if (lines.defence >= 5) strengths.push('Fem i backlinjen ger defensiv stabilitet och bredd via wingbackarna (tolkning).');
  if (lines.attack >= 3) strengths.push('Tre offensiva spelare i topp ger bredd och hög press (tolkning).');
  const clubs = count(ps.map((p) => p.team?.name)).map(([team, c]) => ({ team, count: c }));
  if (clubs[0] && clubs[0].count >= 4) strengths.push(`${clubs[0].count} spelare från ${clubs[0].team} – inspelade relationer (tolkning).`);
  if (filled.length < slots.length) weaknesses.push(`${slots.length - filled.length} positioner är tomma.`);
  return {
    complete: filled.length === slots.length && slots.length === 11,
    filled: filled.length,
    positionalFit,
    outOfPosition,
    unknownPosition,
    lines,
    clubs,
    nationalities: count(ps.map((p) => p.nationality)).map(([nationality, c]) => ({ nationality, count: c })),
    totals,
    strengths,
    weaknesses,
  };
}

export function compareXI(a: SavedXI, b: SavedXI) {
  const A = analyzeXI(a), B = analyzeXI(b);
  const row = (label: string, x: number | null, y: number | null, higherIsBetter = true) => ({
    label, a: x, b: y, better: x === null || y === null || x === y ? null : (x > y) === higherIsBetter ? 'a' : 'b',
  });
  return {
    a: A, b: B,
    rows: [
      row('Positionspassning (%)', A.positionalFit, B.positionalFit),
      row('Mål (säsong, summerat)', A.totals.withStats ? A.totals.goals : null, B.totals.withStats ? B.totals.goals : null),
      row('Assist (säsong, summerat)', A.totals.withStats ? A.totals.assists : null, B.totals.withStats ? B.totals.assists : null),
      row('Snittbetyg', A.totals.avgRating, B.totals.avgRating),
      row('Spelare utanför position', A.outOfPosition.length, B.outOfPosition.length, false),
    ],
    note: 'Jämförelsen bygger bara på data som finns för spelarna. Saknas statistik visas "–".',
  };
}

// --- Delning: kompakt kodning som fungerar i en länk ---

export function encodeXI(xi: SavedXI): string {
  const compact = { n: xi.name, f: xi.formation, k: xi.kind, p: Object.fromEntries(Object.entries(xi.players).map(([k, p]) => [k, [p.id, p.name, p.position ?? '', p.team?.name ?? '', p.team?.id ?? '']])) };
  const json = JSON.stringify(compact);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeXI(code: string, id = 'shared'): SavedXI {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const json = decodeURIComponent(escape(atob(b64)));
  const c = JSON.parse(json) as { n: string; f: string; k: XIKind; p: Record<string, [string, string, string, string, string]> };
  if (!FORMATIONS[c.f]) throw new Error('Ogiltig formation');
  const now = new Date().toISOString();
  return {
    id, name: String(c.n).slice(0, 80), kind: c.k ?? 'dream', formation: c.f, createdAt: now, updatedAt: now,
    players: Object.fromEntries(Object.entries(c.p).filter(([k]) => FORMATIONS[c.f]!.some((s) => s.id === k)).map(([k, [pid, name, pos, team, teamId]]) => [k, {
      id: String(pid), name: String(name).slice(0, 80), position: (['GK', 'DF', 'MF', 'FW'].includes(pos) ? pos : undefined) as Position | undefined,
      team: team ? { id: teamId, name: team } : undefined,
    }])),
  };
}

/**
 * Bästa elvan efter betyg (t.ex. veckans/månadens elva). Varje spelare placeras i den roll där
 * hen passar bäst; högst betyg väljs först. Kräver betyg från riktiga matcher – inga gissningar.
 */
export function bestXIFromRatings(
  candidates: Array<{ rating: PlayerRating; player: XIPlayer; matches: number }>,
  formation = '4-3-3',
  meta: { name: string; kind: XIKind; period?: string; source: string },
): SavedXI | null {
  const slots = FORMATIONS[formation]!;
  const pool = candidates.filter((c) => c.rating.rating !== null && c.player.position).sort((a, b) => b.rating.rating! - a.rating.rating!);
  const players: Record<string, XIPlayer> = {};
  const used = new Set<string>();
  for (const c of pool) {
    if (used.has(c.player.id)) continue;
    const free = slots.filter((s) => !players[s.id] && (ROLE_FIT[s.role][c.player.position!] ?? 0) >= 1);
    if (!free.length) continue;
    players[free[0]!.id] = { ...c.player, stats: { ...c.player.stats, rating: c.rating.rating! } };
    used.add(c.player.id);
    if (Object.keys(players).length === 11) break;
  }
  if (Object.keys(players).length < 11) return null;
  const now = new Date().toISOString();
  return {
    id: `gen:${meta.kind}:${meta.period ?? now}`, name: meta.name, kind: meta.kind, formation, players, createdAt: now, updatedAt: now,
    generated: { method: 'Högst betyg (appens betygssystem) per position, bland spelare med betyg i perioden.', period: meta.period, source: meta.source },
  };
}
