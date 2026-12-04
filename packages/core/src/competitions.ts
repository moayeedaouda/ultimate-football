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

export const COMPETITIONS: CompetitionDef[] = [
  {
    id: 'allsvenskan', name: 'Allsvenskan', country: se, type: 'league', seasonFormat: 'calendar', teams: 16, popularity: 95,
    ids: { 'api-football': '113' },
    zones: [
      { from: 1, to: 1, zone: 'champions', label: 'Svenska mästare – Champions League-kval' },
      { from: 2, to: 3, zone: 'europe-qualifier', label: 'Conference League-kval' },
      { from: 14, to: 14, zone: 'relegation-playoff', label: 'Kvalspel mot Superettan' },
      { from: 15, to: 16, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'superettan', name: 'Superettan', country: se, type: 'league', seasonFormat: 'calendar', teams: 16, popularity: 60,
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
    id: 'damallsvenskan', name: 'Damallsvenskan', country: se, type: 'league', seasonFormat: 'calendar', teams: 14, popularity: 55, women: true,
    ids: {}, lookup: { country: 'Sweden', name: 'Damallsvenskan' },
    zones: [
      { from: 1, to: 1, zone: 'champions', label: 'Svenska mästare – Champions League-kval' },
      { from: 12, to: 12, zone: 'relegation-playoff', label: 'Kvalspel' },
      { from: 13, to: 14, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'premier-league', name: 'Premier League', country: en, type: 'league', seasonFormat: 'split', teams: 20, popularity: 100,
    ids: { 'api-football': '39', 'football-data': 'PL', openfootball: 'en.1' },
    zones: [
      { from: 1, to: 4, zone: 'champions', label: 'Champions League' },
      { from: 5, to: 5, zone: 'europe', label: 'Europa League' },
      { from: 18, to: 20, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'la-liga', name: 'La Liga', country: es, type: 'league', seasonFormat: 'split', teams: 20, popularity: 90,
    ids: { 'api-football': '140', 'football-data': 'PD', openfootball: 'es.1' },
    zones: [
      { from: 1, to: 4, zone: 'champions', label: 'Champions League' },
      { from: 5, to: 5, zone: 'europe', label: 'Europa League' },
      { from: 6, to: 6, zone: 'europe-qualifier', label: 'Conference League-kval' },
      { from: 18, to: 20, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'bundesliga', name: 'Bundesliga', country: de, type: 'league', seasonFormat: 'split', teams: 18, popularity: 88,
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
    id: 'serie-a', name: 'Serie A', country: it, type: 'league', seasonFormat: 'split', teams: 20, popularity: 85,
    ids: { 'api-football': '135', 'football-data': 'SA', openfootball: 'it.1' },
    zones: [
      { from: 1, to: 4, zone: 'champions', label: 'Champions League' },
      { from: 5, to: 5, zone: 'europe', label: 'Europa League' },
      { from: 6, to: 6, zone: 'europe-qualifier', label: 'Conference League-kval' },
      { from: 18, to: 20, zone: 'relegation', label: 'Nedflyttning' },
    ],
  },
  {
    id: 'ligue-1', name: 'Ligue 1', country: fr, type: 'league', seasonFormat: 'split', teams: 18, popularity: 80,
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
  { id: 'u21-euro-qual', name: 'U21-EM-kval', country: eu, type: 'international', seasonFormat: 'split', popularity: 35, youth: true, ids: {}, lookup: { name: 'Euro U21 - Qualification' }, zones: [] },
];

export function competitionById(id: string): CompetitionDef | undefined {
  return COMPETITIONS.find((c) => c.id === id);
}

export function competitionByProviderId(provider: keyof CompetitionDef['ids'], providerId: string): CompetitionDef | undefined {
  return COMPETITIONS.find((c) => c.ids[provider] === providerId);
}

/** Aktuell säsongsetikett för en tävling vid ett givet datum. Split-säsonger startar i juli. */
export function currentSeason(def: Pick<CompetitionDef, 'seasonFormat'>, now = new Date()): string {
  const y = now.getUTCFullYear();
  if (def.seasonFormat === 'calendar') return String(y);
  const start = now.getUTCMonth() >= 6 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function zoneFor(def: CompetitionDef | undefined, rank: number): ZoneRule | undefined {
  return def?.zones.find((z) => rank >= z.from && rank <= z.to);
}
