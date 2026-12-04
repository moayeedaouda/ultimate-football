import { FINISHED_STATUSES, type Fixture, LIVE_STATUSES, type MatchStatus } from '@ufa/core';

export const isLive = (s: MatchStatus) => LIVE_STATUSES.has(s);
export const isFinished = (s: MatchStatus) => FINISHED_STATUSES.has(s);

export function isoDate(d: Date): string {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function kickoffTime(f: Fixture, lang: 'sv' | 'en' = 'sv'): string {
  if (!f.timeKnown) return lang === 'sv' ? 'Tid ej satt' : 'TBD';
  return new Date(f.kickoff).toLocaleTimeString(lang === 'sv' ? 'sv-SE' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function dayLabel(iso: string, lang: 'sv' | 'en' = 'sv'): string {
  return new Date(iso).toLocaleDateString(lang === 'sv' ? 'sv-SE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function statusLabel(f: Fixture, lang: 'sv' | 'en' = 'sv'): string {
  const sv = lang === 'sv';
  switch (f.status) {
    case 'live-1h':
    case 'live-2h':
    case 'extra-time':
      return f.minute !== undefined ? `${f.minute}${f.injuryTime ? `+${f.injuryTime}` : ''}'` : 'LIVE';
    case 'halftime': return sv ? 'HT' : 'HT';
    case 'break': return sv ? 'Paus' : 'Break';
    case 'penalties': return sv ? 'Straffar' : 'Pens';
    case 'finished': return sv ? 'Slut' : 'FT';
    case 'finished-aet': return sv ? 'Slut (fl)' : 'AET';
    case 'finished-pen': return sv ? 'Slut (str)' : 'Pens';
    case 'postponed': return sv ? 'Uppskjuten' : 'Postp.';
    case 'cancelled': return sv ? 'Inställd' : 'Canc.';
    case 'suspended': return sv ? 'Avbruten' : 'Susp.';
    case 'abandoned': return sv ? 'Avbruten' : 'Aband.';
    case 'unknown': return sv ? 'Resultat saknas' : 'No result';
    default: return kickoffTime(f, lang);
  }
}

export function relativeTime(iso: string, lang: 'sv' | 'en' = 'sv'): string {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return lang === 'sv' ? 'nyss' : 'just now';
  if (min < 60) return lang === 'sv' ? `${min} min sedan` : `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return lang === 'sv' ? `${h} tim sedan` : `${h}h ago`;
  return dayLabel(iso, lang);
}

export const pct = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;

export function age(birth?: string): number | undefined {
  if (!birth) return undefined;
  const b = new Date(birth);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
}

export const POSITION_LABEL: Record<string, string> = { GK: 'Målvakt', DF: 'Försvarare', MF: 'Mittfältare', FW: 'Anfallare' };

export const METRIC_LABEL: Record<string, string> = {
  goals: 'Mål', assists: 'Assist', shots: 'Skott', shotsOnTarget: 'Skott på mål', xg: 'xG', xa: 'xA', passes: 'Passningar',
  keyPasses: 'Nyckelpassningar', tackles: 'Tacklingar', interceptions: 'Brytningar', duelsWon: 'Vunna dueller',
  aerialDuelsWon: 'Vunna luftdueller', recoveries: 'Bollåtervinningar',
};

export const STAT_LABEL: Record<string, string> = {
  possession: 'Bollinnehav', xg: 'Förväntade mål (xG)', shots: 'Skott', shotsOnTarget: 'Skott på mål', shotsOffTarget: 'Skott utanför',
  blockedShots: 'Blockerade skott', shotsInsideBox: 'Skott i straffområdet', corners: 'Hörnor', fouls: 'Frisparkar (fouls)', offsides: 'Offside',
  yellowCards: 'Gula kort', redCards: 'Röda kort', saves: 'Räddningar', passes: 'Passningar', passesAccurate: 'Lyckade passningar',
  passAccuracy: 'Passningsprocent', tackles: 'Tacklingar', duelsWon: 'Vunna dueller', freeKicks: 'Frisparkar',
};
