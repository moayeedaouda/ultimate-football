import type { Competition, Zone } from './types';

/**
 * Tävlingsregister med zonregler. Zonreglerna anger standardplaceringar enligt
 * respektive tävlings reglemente. Europeiska platser kan påverkas av cupvinnare
 * och UEFA:s koefficient – därför märks de "preliminärt" i UI:t.
 *
 * `ids` mappar vårt interna id till respektive leverantörs id.
 */
export interface ZoneRule {
  from: number;
  to: number;
  zone: Zone;
  label: string;
}

export interface CompetitionDef extends Competition {
  ids: Partial<Record<'api-football' | 'football-data' | 'openfootball', string>>;
  zones: ZoneRule[];
  /** Antal lag (för validering av tabell). */
  teams?: number;
  /** Säsongsformat: 'split' = 2026-27, 'calendar' = 2026. */
  seasonFormat: 'split' | 'calendar';
  popularity: number;
  /** Mästerskap som spelas med jämna mellanrum (t.ex. VM vart 4:e år från 1930). */
  cycle?: { first: number; every: number };
  /** Om leverantörs-id inte är känt: slå upp tävlingen via namn/land vid körning. */
  lookup?: { country?: string; name: string };
}

const se = { name: 'Sverige', code: 'SE' };
const en = { name: 'England', code: 'GB-ENG' };
const es = { name: 'Spanien', code: 'ES' };
const de = { name: 'Tyskland', code: 'DE' };
const it = { name: 'Italien', code: 'IT' };
const fr = { name: 'Frankrike', code: 'FR' };
const eu = { name: 'Europa' };
const world = { name: 'Världen' };
const nl = { name: 'Nederländerna', code: 'NL' };
const pt = { name: 'Portugal', code: 'PT' };
const sco = { name: 'Skottland', code: 'GB-SCT' };
const tr = { name: 'Turkiet', code: 'TR' };
const be = { name: 'Belgien', code: 'BE' };
const at = { name: 'Österrike', code: 'AT' };
const gr = { name: 'Grekland', code: 'GR' };
const us = { name: 'USA', code: 'US' };
const br = { name: 'Brasilien', code: 'BR' };
const ar = { name: 'Argentina', code: 'AR' };
const sa = { name: 'Sydamerika' };

export const COMPETITIONS: CompetitionDef[] = [
  {
    id: 'allsvenskan', tier: 1, name: 'Allsvenskan', country: se, type: 'league', seasonFormat: 'calendar', teams: 16, popularity: 95,
    ids: { 'api-football': '113' },
    zones: [
      { from: 1, to: 1, zone: 'champions', label: 'Svenska mästare – Champions League-kval' },
      { from: 2, to: 3, zone: 'europe-qualifier', label: 'Conference League-kval' },
      { from: 14, to: 14, zone: 'relegation-playoff', label: 'Kvalspel mot Superettan' },
      { from: 15, to: 16, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'superettan', tier: 2, name: 'Superettan', country: se, type: 'league', seasonFormat: 'calendar', teams: 16, popularity: 60,
    ids: { 'api-football': '114' },
    zones: [
      { from: 1, to: 2, zone: 'promotion', label: 'Uppflyttning till Allsvenskan' },
      { from: 3, to: 3, zone: 'promotion-playoff', label: 'Kvalspel mot Allsvenskan' },
      { from: 13, to: 14, zone: 'relegation-playoff', label: 'Kvalspel mot Ettan' },
      { from: 15, to: 16, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  { id: 'svenska-cupen', name: 'Svenska cupen', country: se, type: 'cup', seasonFormat: 'split', popularity: 50, ids: { 'api-football': '115' }, zones: [] },
  {
    id: 'damallsvenskan', tier: 1, name: 'Damallsvenskan', country: se, type: 'league', seasonFormat: 'calendar', teams: 14, popularity: 55, women: true,
    ids: {}, lookup: { country: 'Sweden', name: 'Damallsvenskan' },
    zones: [
      { from: 1, to: 1, zone: 'champions', label: 'Svenska mästare – Champions League-kval' },
      { from: 12, to: 12, zone: 'relegation-playoff', label: 'Kvalspel' },
      { from: 13, to: 14, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'premier-league', tier: 1, name: 'Premier League', country: en, type: 'league', seasonFormat: 'split', teams: 20, popularity: 100,
    ids: { 'api-football': '39', 'football-data': 'PL', openfootball: 'en.1' },
    zones: [
      { from: 1, to: 4, zone: 'champions', label: 'Champions League' },
      { from: 5, to: 5, zone: 'europe', label: 'Europa League' },
      { from: 18, to: 20, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'la-liga', tier: 1, name: 'La Liga', country: es, type: 'league', seasonFormat: 'split', teams: 20, popularity: 90,
    ids: { 'api-football': '140', 'football-data': 'PD', openfootball: 'es.1' },
    zones: [
      { from: 1, to: 4, zone: 'champions', label: 'Champions League' },
      { from: 5, to: 5, zone: 'europe', label: 'Europa League' },
      { from: 6, to: 6, zone: 'europe-qualifier', label: 'Conference League-kval' },
      { from: 18, to: 20, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'bundesliga', tier: 1, name: 'Bundesliga', country: de, type: 'league', seasonFormat: 'split', teams: 18, popularity: 88,
    ids: { 'api-football': '78', 'football-data': 'BL1', openfootball: 'de.1' },
    zones: [
      { from: 1, to: 4, zone: 'champions', label: 'Champions League' },
      { from: 5, to: 5, zone: 'europe', label: 'Europa League' },
      { from: 6, to: 6, zone: 'europe-qualifier', label: 'Conference League-kval' },
      { from: 16, to: 16, zone: 'relegation-playoff', label: 'Kvalspel (Relegation)' },
      { from: 17, to: 18, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'serie-a', tier: 1, name: 'Serie A', country: it, type: 'league', seasonFormat: 'split', teams: 20, popularity: 85,
    ids: { 'api-football': '135', 'football-data': 'SA', openfootball: 'it.1' },
    zones: [
      { from: 1, to: 4, zone: 'champions', label: 'Champions League' },
      { from: 5, to: 5, zone: 'europe', label: 'Europa League' },
      { from: 6, to: 6, zone: 'europe-qualifier', label: 'Conference League-kval' },
      { from: 18, to: 20, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'ligue-1', tier: 1, name: 'Ligue 1', country: fr, type: 'league', seasonFormat: 'split', teams: 18, popularity: 80,
    ids: { 'api-football': '61', 'football-data': 'FL1', openfootball: 'fr.1' },
    zones: [
      { from: 1, to: 3, zone: 'champions', label: 'Champions League' },
      { from: 4, to: 4, zone: 'europe-qualifier', label: 'Champions League-kval' },
      { from: 5, to: 5, zone: 'europe', label: 'Europa League' },
      { from: 6, to: 6, zone: 'europe-qualifier', label: 'Conference League-kval' },
      { from: 16, to: 16, zone: 'relegation-playoff', label: 'Kvalspel' },
      { from: 17, to: 18, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'champions-league', name: 'Champions League', country: eu, type: 'cup', seasonFormat: 'split', teams: 36, popularity: 98,
    ids: { 'api-football': '2', 'football-data': 'CL' },
    zones: [
      { from: 1, to: 8, zone: 'champions', label: 'Åttondelsfinal' },
      { from: 9, to: 24, zone: 'playoff', label: 'Playoff till åttondel' },
    ],
  },
  {
    id: 'europa-league', name: 'Europa League', country: eu, type: 'cup', seasonFormat: 'split', teams: 36, popularity: 75,
    ids: { 'api-football': '3' },
    zones: [
      { from: 1, to: 8, zone: 'champions', label: 'Åttondelsfinal' },
      { from: 9, to: 24, zone: 'playoff', label: 'Playoff till åttondel' },
    ],
  },
  {
    id: 'conference-league', name: 'Conference League', country: eu, type: 'cup', seasonFormat: 'split', teams: 36, popularity: 65,
    ids: { 'api-football': '848' },
    zones: [
      { from: 1, to: 8, zone: 'champions', label: 'Åttondelsfinal' },
      { from: 9, to: 24, zone: 'playoff', label: 'Playoff till åttondel' },
    ],
  },
  { id: 'friendlies', name: 'Landskamper (vänskap)', country: world, type: 'international', seasonFormat: 'calendar', popularity: 50, ids: { 'api-football': '10' }, zones: [] },
  { id: 'wc-qual-europe', name: 'VM-kval Europa', country: world, type: 'international', seasonFormat: 'calendar', popularity: 70, ids: { 'api-football': '32' }, zones: [] },
  { id: 'nations-league', name: 'Nations League', country: eu, type: 'international', seasonFormat: 'split', popularity: 60, ids: { 'api-football': '5' }, zones: [] },
  { id: 'womens-champions-league', name: 'Champions League (dam)', country: eu, type: 'cup', seasonFormat: 'split', popularity: 55, women: true, ids: {}, lookup: { name: 'UEFA Champions League Women' }, zones: [] },
  { id: 'u21-euro-qual', name: 'U21-EM-kval', country: eu, type: 'international', seasonFormat: 'split', popularity: 35, youth: true, ageGroup: 'U21', ids: {}, lookup: { name: 'Euro U21 - Qualification' }, zones: [] },

  // --- Sverige, lägre nivåer och dam/ungdom (leverantörs-id slås upp via namn för att inte gissa) ---
  { id: 'ettan-norra', tier: 3, name: 'Ettan Norra', country: se, type: 'league', seasonFormat: 'calendar', popularity: 30, ids: {}, lookup: { country: 'Sweden', name: 'Ettan - Norra' }, zones: [] },
  { id: 'ettan-sodra', tier: 3, name: 'Ettan Södra', country: se, type: 'league', seasonFormat: 'calendar', popularity: 30, ids: {}, lookup: { country: 'Sweden', name: 'Ettan - Södra' }, zones: [] },
  { id: 'elitettan', tier: 2, name: 'Elitettan', country: se, type: 'league', seasonFormat: 'calendar', popularity: 25, women: true, ids: {}, lookup: { country: 'Sweden', name: 'Elitettan' }, zones: [] },
  { id: 'svenska-cupen-dam', name: 'Svenska cupen (dam)', country: se, type: 'cup', seasonFormat: 'split', popularity: 20, women: true, ids: {}, lookup: { country: 'Sweden', name: 'Svenska Cupen - Women' }, zones: [] },
  // --- England ---
  {
    id: 'championship', tier: 2, name: 'Championship', country: en, type: 'league', seasonFormat: 'split', teams: 24, popularity: 70,
    ids: { 'api-football': '40', 'football-data': 'ELC', openfootball: 'en.2' },
    zones: [
      { from: 1, to: 2, zone: 'promotion', label: 'Uppflyttning till Premier League' },
      { from: 3, to: 6, zone: 'promotion-playoff', label: 'Playoff om uppflyttning' },
      { from: 22, to: 24, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'league-one', tier: 3, name: 'League One', country: en, type: 'league', seasonFormat: 'split', teams: 24, popularity: 40,
    ids: { 'api-football': '41', openfootball: 'en.3' },
    zones: [
      { from: 1, to: 2, zone: 'promotion', label: 'Uppflyttning' },
      { from: 3, to: 6, zone: 'promotion-playoff', label: 'Playoff om uppflyttning' },
      { from: 21, to: 24, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'league-two', tier: 4, name: 'League Two', country: en, type: 'league', seasonFormat: 'split', teams: 24, popularity: 30,
    ids: { 'api-football': '42', openfootball: 'en.4' },
    zones: [
      { from: 1, to: 3, zone: 'promotion', label: 'Uppflyttning' },
      { from: 4, to: 7, zone: 'promotion-playoff', label: 'Playoff om uppflyttning' },
      { from: 23, to: 24, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  { id: 'fa-cup', name: 'FA-cupen', country: en, type: 'cup', seasonFormat: 'split', popularity: 55, ids: { 'api-football': '45' }, zones: [] },
  // --- Spanien, Tyskland, Italien, Frankrike – andraligor och cuper ---
  { id: 'segunda', tier: 2, name: 'Segunda División', country: es, type: 'league', seasonFormat: 'split', teams: 22, popularity: 40, ids: { 'api-football': '141', openfootball: 'es.2' }, zones: [] },
  {
    id: 'bundesliga-2', tier: 2, name: '2. Bundesliga', country: de, type: 'league', seasonFormat: 'split', teams: 18, popularity: 45,
    ids: { 'api-football': '79', openfootball: 'de.2' },
    zones: [
      { from: 1, to: 2, zone: 'promotion', label: 'Uppflyttning till Bundesliga' },
      { from: 3, to: 3, zone: 'promotion-playoff', label: 'Kvalspel (Relegation)' },
      { from: 16, to: 16, zone: 'relegation-playoff', label: 'Kvalspel mot 3. Liga' },
      { from: 17, to: 18, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  { id: 'serie-b', tier: 2, name: 'Serie B', country: it, type: 'league', seasonFormat: 'split', teams: 20, popularity: 40, ids: { 'api-football': '136', openfootball: 'it.2' }, zones: [] },
  { id: 'ligue-2', tier: 2, name: 'Ligue 2', country: fr, type: 'league', seasonFormat: 'split', teams: 18, popularity: 35, ids: { 'api-football': '62', openfootball: 'fr.2' }, zones: [] },
  { id: 'copa-del-rey', name: 'Copa del Rey', country: es, type: 'cup', seasonFormat: 'split', popularity: 45, ids: { 'api-football': '143' }, zones: [] },
  { id: 'dfb-pokal', name: 'DFB-Pokal', country: de, type: 'cup', seasonFormat: 'split', popularity: 45, ids: { 'api-football': '81' }, zones: [] },
  { id: 'coppa-italia', name: 'Coppa Italia', country: it, type: 'cup', seasonFormat: 'split', popularity: 40, ids: { 'api-football': '137' }, zones: [] },
  { id: 'coupe-de-france', name: 'Coupe de France', country: fr, type: 'cup', seasonFormat: 'split', popularity: 35, ids: { 'api-football': '66' }, zones: [] },
  // --- Övriga Europa ---
  { id: 'eredivisie', tier: 1, name: 'Eredivisie', country: nl, type: 'league', seasonFormat: 'split', teams: 18, popularity: 60, ids: { 'api-football': '88', 'football-data': 'DED', openfootball: 'nl.1' }, zones: [] },
  { id: 'primeira-liga', tier: 1, name: 'Primeira Liga', country: pt, type: 'league', seasonFormat: 'split', teams: 18, popularity: 55, ids: { 'api-football': '94', 'football-data': 'PPL', openfootball: 'pt.1' }, zones: [] },
  { id: 'scottish-premiership', tier: 1, name: 'Scottish Premiership', country: sco, type: 'league', seasonFormat: 'split', teams: 12, popularity: 45, ids: { 'api-football': '179', openfootball: 'sco.1' }, zones: [] },
  { id: 'super-lig', tier: 1, name: 'Süper Lig', country: tr, type: 'league', seasonFormat: 'split', popularity: 45, ids: { 'api-football': '203', openfootball: 'tr.1' }, zones: [] },
  { id: 'belgian-pro-league', tier: 1, name: 'Pro League', country: be, type: 'league', seasonFormat: 'split', popularity: 40, ids: { 'api-football': '144', openfootball: 'be.1' }, zones: [] },
  { id: 'austrian-bundesliga', tier: 1, name: 'Bundesliga (Österrike)', country: at, type: 'league', seasonFormat: 'split', popularity: 30, ids: { 'api-football': '218', openfootball: 'at.1' }, zones: [] },
  { id: 'greek-super-league', tier: 1, name: 'Super League (Grekland)', country: gr, type: 'league', seasonFormat: 'split', popularity: 30, ids: { 'api-football': '197', openfootball: 'gr.1' }, zones: [] },
  // --- Amerika ---
  { id: 'mls', tier: 1, name: 'MLS', country: us, type: 'league', seasonFormat: 'calendar', popularity: 45, ids: { 'api-football': '253' }, zones: [] },
  { id: 'brasileirao', tier: 1, name: 'Brasileirão Série A', country: br, type: 'league', seasonFormat: 'calendar', teams: 20, popularity: 50, ids: { 'api-football': '71', 'football-data': 'BSA', openfootball: 'br.1' }, zones: [] },
  { id: 'liga-profesional', tier: 1, name: 'Liga Profesional', country: ar, type: 'league', seasonFormat: 'calendar', popularity: 40, ids: { 'api-football': '128', openfootball: 'ar.1' }, zones: [] },
  { id: 'copa-libertadores', name: 'Copa Libertadores', country: sa, type: 'cup', seasonFormat: 'calendar', popularity: 45, ids: { 'api-football': '13' }, zones: [] },
  // --- Mästerskap och landslag ---
  { id: 'world-cup', name: 'VM', country: world, type: 'international', seasonFormat: 'calendar', popularity: 99, ids: { 'api-football': '1', 'football-data': 'WC', openfootball: 'worldcup' }, cycle: { first: 1930, every: 4 }, zones: [] },
  { id: 'euro', name: 'EM', country: eu, type: 'international', seasonFormat: 'calendar', popularity: 90, ids: { 'api-football': '4', 'football-data': 'EC', openfootball: 'euro' }, cycle: { first: 1960, every: 4 }, zones: [] },
  { id: 'womens-world-cup', name: 'VM (dam)', country: world, type: 'international', seasonFormat: 'calendar', popularity: 60, women: true, ids: {}, lookup: { name: 'World Cup - Women' }, zones: [] },
  { id: 'womens-euro', name: 'EM (dam)', country: eu, type: 'international', seasonFormat: 'calendar', popularity: 55, women: true, ids: {}, lookup: { name: 'UEFA Championship - Women' }, zones: [] },
  { id: 'u21-euro', name: 'U21-EM', country: eu, type: 'international', seasonFormat: 'calendar', popularity: 40, youth: true, ageGroup: 'U21', ids: {}, lookup: { name: 'UEFA U21 Championship' }, zones: [] },
  { id: 'u19-euro', name: 'U19-EM', country: eu, type: 'international', seasonFormat: 'calendar', popularity: 25, youth: true, ageGroup: 'U19', ids: {}, lookup: { name: 'UEFA U19 Championship' }, zones: [] },
  { id: 'youth-league', name: 'UEFA Youth League', country: eu, type: 'cup', seasonFormat: 'split', popularity: 25, youth: true, ageGroup: 'U19', ids: {}, lookup: { name: 'UEFA Youth League' }, zones: [] },
];

export function competitionById(id: string): CompetitionDef | undefined {
  return COMPETITIONS.find((c) => c.id === id);
}

export function competitionByProviderId(provider: keyof CompetitionDef['ids'], providerId: string): CompetitionDef | undefined {
  return COMPETITIONS.find((c) => c.ids[provider] === providerId);
}

/** Aktuell säsongsetikett för en tävling vid ett givet datum. Split-säsonger startar i juli. */
export function currentSeason(def: Pick<CompetitionDef, 'seasonFormat'> & { cycle?: CompetitionDef['cycle'] }, now = new Date()): string {
  const y = now.getUTCFullYear();
  if (def.cycle) return String(y - ((y - def.cycle.first) % def.cycle.every));
  if (def.seasonFormat === 'calendar') return String(y);
  const start = now.getUTCMonth() >= 6 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function zoneFor(def: CompetitionDef | undefined, rank: number): ZoneRule | undefined {
  return def?.zones.find((z) => rank >= z.from && rank <= z.to);
}

/** Dynamiskt id för tävlingar som bara finns i leverantörens katalog, t.ex. "af:league-116". */
export function isDynamicCompetitionId(id: string): boolean {
  return /^af:league-\d+$/.test(id);
}

const WOMEN_RE = /women|femini|frauen|femenin|damallsvenskan|elitettan|\bwsl\b|\bdam\b|\bw-league|nwsl/i;
const YOUTH_RE = /\bu-?(1[5-9]|2[0-3])\b|youth|junior|primavera|reserves|\bu\d{2}\b/i;

/** Härleder kön och åldersklass ur tävlingens namn (för leverantörskatalog utan sådana fält). */
export function classifyCompetitionName(name: string): { women: boolean; youth: boolean; ageGroup?: string } {
  const age = name.match(/\bU-?(\d{2})\b/i)?.[1];
  return { women: WOMEN_RE.test(name), youth: YOUTH_RE.test(name), ageGroup: age ? `U${age}` : /youth/i.test(name) ? 'Ungdom' : undefined };
}
