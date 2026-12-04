import type { Fixture } from './types';
import { FINISHED_STATUSES } from './types';

/**
 * Matchprognosmodell: tidsviktad Poisson-modell för lagens anfalls- och försvarsstyrka
 * med hemmafördel och Dixon–Coles-korrektion för låga resultat (0-0, 1-0, 0-1, 1-1).
 *
 * Modellen visas bara för användare om den klarat valideringen i `backtest()` (måste slå
 * en naiv baslinje på Ranked Probability Score över tillräckligt många matcher).
 *
 * Begränsningar som redovisas i UI/AI: modellen ser inte skador, avstängningar, rotation
 * eller matchbelastning. Dessa faktorer beskrivs kvalitativt, inte i sannolikheterna.
 */

export interface Observation {
  t: number; // epoch ms
  home: string;
  away: string;
  hg: number;
  ag: number;
  /** Valfritt xG – används om källan levererar det. */
  hxg?: number;
  axg?: number;
}

export interface ModelParams {
  attack: Record<string, number>;
  defence: Record<string, number>;
  homeAdv: number;
  baseRate: number;
  rho: number;
  /** Effektivt antal (viktade) matcher per lag, för osäkerhetsredovisning. */
  sampleSize: Record<string, number>;
  fittedAt: number;
  matches: number;
}

export interface FitOptions {
  /** Halveringstid för vikt i dagar. */
  halfLifeDays?: number;
  /** Pseudo-observationer som drar mot ligagenomsnitt (regularisering). */
  priorWeight?: number;
  /** Andel xG i målmåttet när xG finns (0..1). */
  xgBlend?: number;
  iterations?: number;
}

const DAY = 86_400_000;

export function observationsFromFixtures(fixtures: Fixture[]): Observation[] {
  return fixtures
    .filter((f) => FINISHED_STATUSES.has(f.status) && f.score.home !== null && f.score.away !== null)
    .map((f) => ({ t: Date.parse(f.kickoff), home: f.home.id, away: f.away.id, hg: f.score.home!, ag: f.score.away! }));
}

export function fitModel(obs: Observation[], at: number, opts: FitOptions = {}): ModelParams {
  const halfLife = (opts.halfLifeDays ?? 240) * DAY;
  const prior = opts.priorWeight ?? 3;
  const blend = opts.xgBlend ?? 0.5;
  const iters = opts.iterations ?? 60;
  const data = obs
    .filter((o) => o.t < at)
    .map((o) => {
      const w = Math.pow(0.5, (at - o.t) / halfLife);
      const hy = o.hxg !== undefined ? (1 - blend) * o.hg + blend * o.hxg : o.hg;
      const ay = o.axg !== undefined ? (1 - blend) * o.ag + blend * o.axg : o.ag;
      return { ...o, w, hy, ay };
    });

  const teams = new Set<string>();
  for (const d of data) { teams.add(d.home); teams.add(d.away); }
  const attack: Record<string, number> = {};
  const defence: Record<string, number> = {};
  const sampleSize: Record<string, number> = {};
  for (const t of teams) { attack[t] = 1; defence[t] = 1; sampleSize[t] = 0; }
  for (const d of data) { sampleSize[d.home]! += d.w; sampleSize[d.away]! += d.w; }

  const totalW = data.reduce((s, d) => s + d.w, 0) || 1;
  const baseRate = data.reduce((s, d) => s + d.w * (d.hy + d.ay), 0) / (2 * totalW) || 1.35;
  let homeAdv = 1.2;

  for (let it = 0; it < iters; it++) {
    const num: Record<string, number> = {};
    const den: Record<string, number> = {};
    for (const t of teams) { num[t] = prior * baseRate; den[t] = prior * baseRate; }
    for (const d of data) {
      num[d.home]! += d.w * d.hy;
      den[d.home]! += d.w * baseRate * homeAdv * defence[d.away]!;
      num[d.away]! += d.w * d.ay;
      den[d.away]! += d.w * baseRate * defence[d.home]!;
    }
    for (const t of teams) attack[t] = num[t]! / den[t]!;
    const meanA = mean(Object.values(attack));
    for (const t of teams) attack[t]! /= meanA;

    const dn: Record<string, number> = {};
    const dd: Record<string, number> = {};
    for (const t of teams) { dn[t] = prior * baseRate; dd[t] = prior * baseRate; }
    for (const d of data) {
      dn[d.away]! += d.w * d.hy;
      dd[d.away]! += d.w * baseRate * homeAdv * attack[d.home]!;
      dn[d.home]! += d.w * d.ay;
      dd[d.home]! += d.w * baseRate * attack[d.away]!;
    }
    for (const t of teams) defence[t] = dn[t]! / dd[t]!;
    const meanD = mean(Object.values(defence));
    for (const t of teams) defence[t]! /= meanD;

    let hn = 0, hd = 0;
    for (const d of data) { hn += d.w * d.hy; hd += d.w * baseRate * attack[d.home]! * defence[d.away]!; }
    if (hd > 0) homeAdv = clamp(hn / hd, 0.9, 1.6);
  }

  // Dixon–Coles rho via grid search på viktad log-likelihood.
  let rho = 0, best = -Infinity;
  for (let r = -0.2; r <= 0.1001; r += 0.01) {
    let ll = 0;
    for (const d of data) {
      const lh = baseRate * homeAdv * attack[d.home]! * defence[d.away]!;
      const la = baseRate * attack[d.away]! * defence[d.home]!;
      const tau = dcTau(d.hg, d.ag, lh, la, r);
      if (tau <= 0) { ll = -Infinity; break; }
      ll += d.w * Math.log(tau);
    }
    if (ll > best) { best = ll; rho = Math.round(r * 100) / 100; }
  }

  return { attack, defence, homeAdv, baseRate, rho, sampleSize, fittedAt: at, matches: data.length };
}

function dcTau(x: number, y: number, lh: number, la: number, rho: number): number {
  if (x === 0 && y === 0) return 1 - lh * la * rho;
  if (x === 0 && y === 1) return 1 + lh * rho;
  if (x === 1 && y === 0) return 1 + la * rho;
  if (x === 1 && y === 1) return 1 - rho;
  return 1;
}

function poisson(k: number, l: number): number {
  let p = Math.exp(-l);
  for (let i = 1; i <= k; i++) p *= l / i;
  return p;
}

export interface MatchPrediction {
  homeId: string;
  awayId: string;
  expectedGoals: { home: number; away: number };
  probabilities: { home: number; draw: number; away: number };
  over25: number;
  btts: number;
  topScores: Array<{ home: number; away: number; p: number }>;
  /** 'low' om något lag har få viktade matcher i underlaget. */
  confidence: 'low' | 'medium' | 'high';
  notes: string[];
}

/**
 * Sannolikhet för varje resultat (x-y) upp till maxGoals, med Dixon–Coles-korrektion.
 * Används både av `predict` och av säsongssimuleringen så att de bygger på samma fördelning.
 */
export function scoreMatrix(params: ModelParams, homeId: string, awayId: string, maxGoals = 10): { lh: number; la: number; cells: Array<{ home: number; away: number; p: number }> } | null {
  const ah = params.attack[homeId], dh = params.defence[homeId];
  const aa = params.attack[awayId], da = params.defence[awayId];
  if (ah === undefined || aa === undefined || dh === undefined || da === undefined) return null;
  const lh = params.baseRate * params.homeAdv * ah * da;
  const la = params.baseRate * aa * dh;
  const cells: Array<{ home: number; away: number; p: number }> = [];
  let total = 0;
  for (let x = 0; x <= maxGoals; x++) {
    for (let y = 0; y <= maxGoals; y++) {
      const p = poisson(x, lh) * poisson(y, la) * dcTau(x, y, lh, la, params.rho);
      total += p;
      cells.push({ home: x, away: y, p });
    }
  }
  for (const c of cells) c.p /= total;
  return { lh, la, cells };
}

export function predict(params: ModelParams, homeId: string, awayId: string, maxGoals = 10): MatchPrediction | null {
  const m = scoreMatrix(params, homeId, awayId, maxGoals);
  if (!m) return null;
  const { lh, la } = m;
  let pH = 0, pD = 0, pA = 0, over = 0, btts = 0;
  const scores = m.cells.map((c) => ({ ...c }));
  for (const { home: x, away: y, p } of scores) {
    if (x > y) pH += p; else if (x === y) pD += p; else pA += p;
    if (x + y > 2) over += p;
    if (x > 0 && y > 0) btts += p;
  }
  const minSample = Math.min(params.sampleSize[homeId] ?? 0, params.sampleSize[awayId] ?? 0);
  const confidence = minSample < 6 ? 'low' : minSample < 15 ? 'medium' : 'high';
  const notes = [
    'Modellen bygger på resultat (och xG när källan levererar det), viktade mot senare matcher.',
    'Skador, avstängningar, rotation och matchbelastning ingår inte i sannolikheterna.',
  ];
  if (confidence === 'low') notes.push('Litet dataunderlag för minst ett av lagen – hög osäkerhet.');
  return {
    homeId,
    awayId,
    expectedGoals: { home: round2(lh), away: round2(la) },
    probabilities: { home: pH, draw: pD, away: pA },
    over25: over,
    btts,
    topScores: scores.sort((a, b) => b.p - a.p).slice(0, 5),
    confidence,
    notes,
  };
}

/** Ranked Probability Score för ett 1X2-utfall (lägre är bättre). */
export function rps(p: [number, number, number], outcome: 0 | 1 | 2): number {
  const o = [0, 0, 0];
  o[outcome] = 1;
  let cumP = 0, cumO = 0, s = 0;
  for (let i = 0; i < 2; i++) { cumP += p[i]!; cumO += o[i]!; s += (cumP - cumO) ** 2; }
  return s / 2;
}

export interface BacktestResult {
  matches: number;
  model: { rps: number; logLoss: number; accuracy: number };
  baseline: { rps: number; logLoss: number; accuracy: number };
  /** Kalibrering: förutsagd hemmavinst-sannolikhet i hinkar mot faktisk frekvens. */
  calibration: Array<{ bucket: string; predicted: number; actual: number; n: number }>;
  validated: boolean;
  criteria: string;
}

/**
 * Walk-forward-backtest: för varje matchdag tränas modellen ENDAST på tidigare matcher och
 * förutsäger nästa. Baslinje = historisk frekvens för hemma/oavgjort/borta i träningsdatan.
 */
export function backtest(obs: Observation[], opts: FitOptions & { startAfter?: number; minTrain?: number; minMatches?: number } = {}): BacktestResult {
  const sorted = [...obs].sort((a, b) => a.t - b.t);
  const minTrain = opts.minTrain ?? 100;
  const minMatches = opts.minMatches ?? 150;
  const days = [...new Set(sorted.map((o) => Math.floor(o.t / DAY)))];
  let n = 0;
  const m = { rps: 0, ll: 0, acc: 0 };
  const b = { rps: 0, ll: 0, acc: 0 };
  const buckets = Array.from({ length: 5 }, () => ({ p: 0, a: 0, n: 0 }));
  let params: ModelParams | null = null;
  let lastFitDay = -Infinity;

  for (const day of days) {
    const at = day * DAY;
    if (opts.startAfter && at < opts.startAfter) continue;
    const train = sorted.filter((o) => o.t < at);
    if (train.length < minTrain) continue;
    if (day - lastFitDay >= 3 || !params) { params = fitModel(train, at, opts); lastFitDay = day; }
    const hw = train.filter((o) => o.hg > o.ag).length / train.length;
    const dr = train.filter((o) => o.hg === o.ag).length / train.length;
    const base: [number, number, number] = [hw, dr, 1 - hw - dr];
    for (const o of sorted.filter((x) => Math.floor(x.t / DAY) === day)) {
      const pr = predict(params, o.home, o.away);
      if (!pr) continue;
      const p: [number, number, number] = [pr.probabilities.home, pr.probabilities.draw, pr.probabilities.away];
      const outcome: 0 | 1 | 2 = o.hg > o.ag ? 0 : o.hg === o.ag ? 1 : 2;
      n++;
      m.rps += rps(p, outcome); b.rps += rps(base, outcome);
      m.ll += -Math.log(Math.max(p[outcome], 1e-9)); b.ll += -Math.log(Math.max(base[outcome], 1e-9));
      m.acc += argmax(p) === outcome ? 1 : 0; b.acc += argmax(base) === outcome ? 1 : 0;
      const bi = Math.min(4, Math.floor(p[0] * 5));
      buckets[bi]!.p += p[0]; buckets[bi]!.a += outcome === 0 ? 1 : 0; buckets[bi]!.n++;
    }
  }
  const avg = (x: number) => (n ? x / n : NaN);
  const res: BacktestResult = {
    matches: n,
    model: { rps: avg(m.rps), logLoss: avg(m.ll), accuracy: avg(m.acc) },
    baseline: { rps: avg(b.rps), logLoss: avg(b.ll), accuracy: avg(b.acc) },
    calibration: buckets.map((x, i) => ({ bucket: `${i * 20}-${i * 20 + 20}%`, predicted: x.n ? x.p / x.n : NaN, actual: x.n ? x.a / x.n : NaN, n: x.n })),
    validated: false,
    criteria: `Minst ${minMatches} out-of-sample-matcher och lägre RPS och log-loss än baslinjen.`,
  };
  res.validated = n >= minMatches && res.model.rps < res.baseline.rps && res.model.logLoss < res.baseline.logLoss;
  return res;
}

function argmax(p: number[]): number {
  return p.indexOf(Math.max(...p));
}
function mean(v: number[]): number {
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 1;
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
