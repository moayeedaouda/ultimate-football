import type { Fixture, MatchDetail, MatchEvent, PlayerMatchStats, Position } from './types';

/**
 * Transparent betygssystem (skala 1–10, startvärde 6,0).
 *
 * Varje betyg är summan av namngivna faktorer så att användaren kan se exakt vad som
 * påverkat det. Vikterna skiljer sig per position: en mittback belönas mer för brytningar
 * och dueller, en anfallare mer för avslut, en målvakt för räddningar och hållen nolla.
 *
 * Principer:
 * - Endast statistik som källan faktiskt levererar används. Saknad statistik ger 0 i bidrag
 *   och sänker datakvaliteten – den gissas aldrig.
 * - Betyget avrundas till en decimal. Vid lågt underlag visas "begränsat underlag".
 * - Spelare med färre än 15 minuter får inget betyg (för litet underlag).
 */

export const RATING_VERSION = '1.0';
export const MIN_MINUTES_FOR_RATING = 15;
const BASE = 6.0;

export interface RatingFactor {
  key: string;
  label: string;
  /** Bidrag till betyget (+/-). */
  impact: number;
  /** Underliggande värde, t.ex. "2 mål" eller "87 % (52 passningar)". */
  detail: string;
}

export interface PlayerRating {
  playerId: string;
  name: string;
  teamId: string;
  position?: Position;
  minutes?: number;
  /** null = inget betyg (för få minuter eller för lite data). */
  rating: number | null;
  factors: RatingFactor[];
  /** Andel av de statistiktyper som är relevanta för positionen som källan levererade (0–1). */
  dataQuality: number;
  qualityLabel: 'god' | 'begränsad' | 'otillräcklig';
  missing: string[];
  /** Leverantörens eget betyg, visas separat för jämförelse. */
  providerRating?: number;
  note?: string;
}

type Weights = {
  goal: number; assist: number; shotOn: number; keyPass: number; defAction: number; duelWon: number; duelLost: number;
  dribble: number; foul: number; passBaseline: number; passWeight: number; cleanSheet: number; conceded: number; save: number;
};

/** Vikter per position. Dokumenteras i appen under "Så räknas betyget". */
export const POSITION_WEIGHTS: Record<Position, Weights> = {
  GK: { goal: 1.5, assist: 1.0, shotOn: 0.1, keyPass: 0.2, defAction: 0.1, duelWon: 0.05, duelLost: -0.05, dribble: 0, foul: -0.1, passBaseline: 70, passWeight: 0.02, cleanSheet: 0.8, conceded: -0.35, save: 0.3 },
  DF: { goal: 1.3, assist: 0.9, shotOn: 0.15, keyPass: 0.2, defAction: 0.17, duelWon: 0.08, duelLost: -0.06, dribble: 0.1, foul: -0.1, passBaseline: 82, passWeight: 0.025, cleanSheet: 0.5, conceded: -0.15, save: 0 },
  MF: { goal: 1.1, assist: 0.85, shotOn: 0.15, keyPass: 0.25, defAction: 0.12, duelWon: 0.06, duelLost: -0.04, dribble: 0.12, foul: -0.08, passBaseline: 80, passWeight: 0.03, cleanSheet: 0.15, conceded: -0.05, save: 0 },
  FW: { goal: 1.0, assist: 0.8, shotOn: 0.2, keyPass: 0.25, defAction: 0.08, duelWon: 0.05, duelLost: -0.03, dribble: 0.15, foul: -0.05, passBaseline: 72, passWeight: 0.02, cleanSheet: 0, conceded: 0, save: 0 },
};

/** Statistik som är relevant per position (för att mäta datakvalitet). */
const RELEVANT: Record<Position, Array<keyof PlayerMatchStats>> = {
  GK: ['minutes', 'passes', 'passAccuracy', 'duels', 'duelsWon'],
  DF: ['minutes', 'tackles', 'interceptions', 'duels', 'duelsWon', 'passes', 'passAccuracy', 'goals', 'assists'],
  MF: ['minutes', 'passes', 'passAccuracy', 'keyPasses', 'tackles', 'interceptions', 'duels', 'duelsWon', 'dribbles', 'goals', 'assists', 'shotsOnTarget'],
  FW: ['minutes', 'shots', 'shotsOnTarget', 'goals', 'assists', 'keyPasses', 'dribbles', 'duels', 'duelsWon'],
};

const LABELS: Partial<Record<keyof PlayerMatchStats, string>> = {
  minutes: 'speltid', passes: 'passningar', passAccuracy: 'passningsprocent', keyPasses: 'nyckelpassningar', tackles: 'tacklingar',
  interceptions: 'brytningar', duels: 'dueller', duelsWon: 'vunna dueller', dribbles: 'dribblingar', goals: 'mål', assists: 'assist',
  shots: 'skott', shotsOnTarget: 'skott på mål', xg: 'xG', xa: 'xA',
};

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r2 = (x: number) => Math.round(x * 100) / 100;

export interface RatingContext {
  /** Händelser i matchen (kort, självmål, missade straffar). */
  events?: MatchEvent[];
  /** Insläppta mål för spelarens lag medan spelaren var på planen (approximeras med hela matchen om spelaren spelade ≥ 80 min). */
  goalsConceded?: number;
  /** Målvaktsräddningar för laget (från lagstatistik) – används bara för målvakten. */
  teamSaves?: number;
  position?: Position;
}

export function ratePlayer(s: PlayerMatchStats, ctx: RatingContext = {}): PlayerRating {
  const pos: Position = ctx.position ?? 'MF';
  const w = POSITION_WEIGHTS[pos];
  const relevant = RELEVANT[pos];
  const missing = relevant.filter((k) => s[k] === undefined).map((k) => LABELS[k] ?? String(k));
  const dataQuality = r2((relevant.length - missing.length) / relevant.length);
  const qualityLabel = dataQuality >= 0.75 ? 'god' : dataQuality >= 0.4 ? 'begränsad' : 'otillräcklig';
  const base: Omit<PlayerRating, 'rating' | 'factors'> = {
    playerId: s.player.id, name: s.player.name, teamId: s.teamId, position: pos, minutes: s.minutes,
    dataQuality, qualityLabel, missing, providerRating: s.rating,
  };
  if (s.minutes === undefined || s.minutes < MIN_MINUTES_FOR_RATING) {
    return { ...base, rating: null, factors: [], note: s.minutes === undefined ? 'Speltid saknas i källan – inget betyg.' : `Spelade ${s.minutes} min – för kort tid för betyg (minst ${MIN_MINUTES_FOR_RATING}).` };
  }
  if (qualityLabel === 'otillräcklig') {
    return { ...base, rating: null, factors: [], note: 'För lite statistik i källan för ett rättvist betyg.' };
  }

  const f: RatingFactor[] = [];
  const add = (key: string, label: string, impact: number, detail: string) => {
    if (Math.abs(impact) >= 0.005) f.push({ key, label, impact: r2(impact), detail });
  };
  const ev = (ctx.events ?? []).filter((e) => e.player?.id === s.player.id);
  const ownGoals = ev.filter((e) => e.type === 'own-goal').length;
  const missedPens = ev.filter((e) => e.type === 'missed-penalty').length;
  const yellows = ev.filter((e) => e.type === 'yellow').length;
  const reds = ev.filter((e) => e.type === 'red' || e.type === 'second-yellow').length;

  if (s.goals) add('goals', 'Mål', s.goals * w.goal, `${s.goals} mål`);
  if (s.assists) add('assists', 'Assist', s.assists * w.assist, `${s.assists} assist`);
  if (s.shotsOnTarget) add('shotsOnTarget', 'Skott på mål', Math.min(s.shotsOnTarget, 5) * w.shotOn, `${s.shotsOnTarget} av ${s.shots ?? '?'} skott på mål`);
  if (s.xg !== undefined) {
    // Chansernas kvalitet bortom själva målen: små bidrag så att xG inte dubbelräknar målen.
    const diff = (s.goals ?? 0) - s.xg;
    add('xg', 'Avslutseffektivitet (mål − xG)', clamp(diff * 0.2, -0.4, 0.4), `${s.goals ?? 0} mål på ${s.xg.toFixed(2)} xG`);
  }
  if (s.xa !== undefined && s.xa > 0) add('xa', 'Skapade chanser (xA)', Math.min(s.xa, 1.5) * 0.4, `${s.xa.toFixed(2)} xA`);
  if (s.keyPasses) add('keyPasses', 'Skapade målchanser', Math.min(s.keyPasses, 6) * w.keyPass, `${s.keyPasses} nyckelpassningar`);
  if (s.passAccuracy !== undefined && (s.passes ?? 0) >= 10) {
    const volume = Math.min((s.passes ?? 0) / 40, 1.5);
    add('passing', 'Passningskvalitet', clamp((s.passAccuracy - w.passBaseline) * w.passWeight * volume, -0.6, 0.6), `${Math.round(s.passAccuracy)} % av ${s.passes} (referens ${w.passBaseline} % för positionen)`);
  }
  const def = (s.tackles ?? 0) + (s.interceptions ?? 0);
  if (s.tackles !== undefined || s.interceptions !== undefined) {
    add('defensive', 'Bollvinster (tacklingar + brytningar)', Math.min(def, 10) * w.defAction, `${s.tackles ?? 0} tacklingar, ${s.interceptions ?? 0} brytningar`);
  }
  if (s.duels !== undefined && s.duelsWon !== undefined && s.duels > 0) {
    const lost = s.duels - s.duelsWon;
    add('duels', 'Dueller', clamp(s.duelsWon * w.duelWon + lost * w.duelLost, -0.6, 0.8), `${s.duelsWon} av ${s.duels} vunna`);
  }
  if (s.dribbles) add('dribbles', 'Lyckade dribblingar', Math.min(s.dribbles, 6) * w.dribble, `${s.dribbles} lyckade`);
  if (s.foulsCommitted) add('fouls', 'Begångna frisparkar', Math.min(s.foulsCommitted, 6) * w.foul, `${s.foulsCommitted} regelbrott`);
  if (yellows) add('yellow', 'Gult kort', -0.3 * yellows, `${yellows} gult`);
  if (reds) add('red', 'Utvisning', -1.5, 'Rött kort');
  if (ownGoals) add('ownGoal', 'Självmål', -1.0 * ownGoals, `${ownGoals} självmål`);
  if (missedPens) add('missedPen', 'Missad straff', -0.6 * missedPens, `${missedPens} missad straff`);
  if (pos === 'GK' && ctx.teamSaves !== undefined) add('saves', 'Räddningar', Math.min(ctx.teamSaves, 10) * w.save, `${ctx.teamSaves} räddningar`);
  if (ctx.goalsConceded !== undefined && s.minutes >= 60) {
    if (ctx.goalsConceded === 0 && w.cleanSheet) add('cleanSheet', 'Hållen nolla', w.cleanSheet, 'Laget släppte inte in mål');
    else if (ctx.goalsConceded > 0 && w.conceded) add('conceded', 'Insläppta mål', Math.max(ctx.goalsConceded * w.conceded, -1.2), `${ctx.goalsConceded} insläppta`);
  }
  // Kort speltid: dämpa positiva/negativa bidrag något så att inhopp inte får extrema betyg.
  const minuteFactor = s.minutes >= 60 ? 1 : 0.6 + 0.4 * (s.minutes / 60);
  const sum = f.reduce((a, x) => a + x.impact, 0) * minuteFactor;
  if (minuteFactor < 1) f.push({ key: 'minutes', label: 'Justering för speltid', impact: r2(sum - sum / minuteFactor), detail: `${s.minutes} min spelade` });
  const rating = Math.round(clamp(BASE + sum, 1, 10) * 10) / 10;
  return { ...base, rating, factors: f.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact)) };
}

export interface TeamRating {
  teamId: string;
  rating: number | null;
  ratedPlayers: number;
  best?: { playerId: string; name: string; rating: number };
}

export interface MatchRating {
  /** 1–10: hur händelserik/jämn matchen var enligt tillgänglig data. */
  rating: number;
  factors: RatingFactor[];
  dataQuality: 'god' | 'begränsad';
}

export interface MatchRatings {
  players: PlayerRating[];
  teams: { home: TeamRating; away: TeamRating };
  match: MatchRating | null;
  manOfTheMatch?: { playerId: string; name: string; rating: number };
  version: string;
  method: string;
}

/** Position per spelare ur uppställningen (källan anger G/D/M/F). */
function positionsFromLineups(md: MatchDetail): Map<string, Position> {
  const m = new Map<string, Position>();
  for (const l of md.lineups ?? []) for (const p of [...l.startXI, ...l.substitutes]) if (p.position) m.set(p.player.id, p.position);
  return m;
}

export function rateMatch(md: MatchDetail): MatchRatings {
  const f = md.fixture;
  const pos = positionsFromLineups(md);
  const players = (md.players ?? []).map((p) => {
    const isHome = p.teamId === f.home.id;
    const conceded = isHome ? f.score.away : f.score.home;
    const side = isHome ? md.stats?.home : md.stats?.away;
    return ratePlayer(p, {
      events: md.events,
      position: pos.get(p.player.id),
      goalsConceded: conceded ?? undefined,
      teamSaves: pos.get(p.player.id) === 'GK' ? side?.saves : undefined,
    });
  });
  const teamRating = (teamId: string): TeamRating => {
    const rated = players.filter((p) => p.teamId === teamId && p.rating !== null && (p.minutes ?? 0) > 0);
    const mins = rated.reduce((a, p) => a + (p.minutes ?? 0), 0);
    const avg = mins ? rated.reduce((a, p) => a + p.rating! * (p.minutes ?? 0), 0) / mins : null;
    const best = [...rated].sort((a, b) => b.rating! - a.rating!)[0];
    return { teamId, rating: avg === null ? null : Math.round(avg * 10) / 10, ratedPlayers: rated.length, best: best ? { playerId: best.playerId, name: best.name, rating: best.rating! } : undefined };
  };
  const motm = [...players].filter((p) => p.rating !== null && (p.minutes ?? 0) >= 45).sort((a, b) => b.rating! - a.rating!)[0];
  return {
    players,
    teams: { home: teamRating(f.home.id), away: teamRating(f.away.id) },
    match: rateMatchQuality(md),
    manOfTheMatch: motm ? { playerId: motm.playerId, name: motm.name, rating: motm.rating! } : undefined,
    version: RATING_VERSION,
    method: 'Startvärde 6,0 plus positionsviktade bidrag från mål, assist, skott, passningar, bollvinster, dueller, kort och hållen nolla. Endast statistik som källan levererar används.',
  };
}

/** Matchbetyg: underhållning/kvalitet ur mål, chanser, jämnhet och dramatik. */
export function rateMatchQuality(md: MatchDetail): MatchRating | null {
  const f = md.fixture;
  if (f.score.home === null || f.score.away === null) return null;
  const factors: RatingFactor[] = [];
  const add = (key: string, label: string, impact: number, detail: string) => factors.push({ key, label, impact: r2(impact), detail });
  const goals = f.score.home + f.score.away;
  const margin = Math.abs(f.score.home - f.score.away);
  add('goals', 'Antal mål', Math.min(goals, 6) * 0.5, `${goals} mål`);
  add('closeness', 'Jämnhet', margin === 0 ? 0.8 : margin === 1 ? 1.0 : margin === 2 ? 0.3 : -0.3, margin === 0 ? 'Oavgjort' : `${margin} måls marginal`);
  let quality: MatchRating['dataQuality'] = 'begränsad';
  const st = md.stats;
  if (st?.home.shots !== undefined && st.away.shots !== undefined) {
    quality = 'god';
    const shots = st.home.shots + st.away.shots;
    add('shots', 'Avslut', clamp((shots - 20) * 0.06, -0.6, 0.9), `${shots} skott totalt`);
  }
  if (st?.home.xg !== undefined && st.away.xg !== undefined) {
    const xg = st.home.xg + st.away.xg;
    add('xg', 'Chanskvalitet (xG)', clamp((xg - 2.6) * 0.4, -0.6, 0.9), `${xg.toFixed(2)} xG totalt`);
  }
  const ev = md.events ?? [];
  const late = ev.filter((e) => (e.type === 'goal' || e.type === 'penalty-goal' || e.type === 'own-goal') && e.minute >= 80).length;
  if (late) add('late', 'Sena mål', Math.min(late, 3) * 0.4, `${late} mål efter 80:e minuten`);
  const reds = ev.filter((e) => e.type === 'red' || e.type === 'second-yellow').length;
  if (reds) add('reds', 'Utvisningar', 0.2 * reds, `${reds} utvisning(ar)`);
  if (f.penalties) add('penalties', 'Straffläggning', 0.6, `${f.penalties.home}–${f.penalties.away} på straffar`);
  if (f.halftime && f.halftime.home !== null && f.halftime.away !== null) {
    const htLead = Math.sign(f.halftime.home - f.halftime.away);
    const ftLead = Math.sign(f.score.home - f.score.away);
    if (htLead !== 0 && htLead !== ftLead) add('comeback', 'Vändning', 0.8, `Halvtid ${f.halftime.home}–${f.halftime.away}`);
  }
  const rating = Math.round(clamp(4.5 + factors.reduce((a, x) => a + x.impact, 0), 1, 10) * 10) / 10;
  return { rating, factors, dataQuality: quality };
}

/** Betygsform för en spelare över flera matcher (senaste först). */
export function ratingTrend(ratings: Array<{ fixture: Fixture; rating: PlayerRating }>): { average: number | null; last5: number[]; trend: 'upp' | 'ned' | 'stabil' | 'okänd' } {
  const vals = ratings.filter((r) => r.rating.rating !== null).map((r) => r.rating.rating!) ;
  if (!vals.length) return { average: null, last5: [], trend: 'okänd' };
  const last5 = vals.slice(0, 5);
  const avg = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
  if (vals.length < 4) return { average: avg, last5, trend: 'okänd' };
  const recent = (vals[0]! + vals[1]!) / 2;
  const older = vals.slice(2, 5).reduce((a, b) => a + b, 0) / Math.min(3, vals.length - 2);
  return { average: avg, last5, trend: recent - older > 0.3 ? 'upp' : older - recent > 0.3 ? 'ned' : 'stabil' };
}
