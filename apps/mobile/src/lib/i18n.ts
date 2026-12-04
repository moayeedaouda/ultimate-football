import { usePrefs } from './store';

const sv = {
  home: 'Hem', matches: 'Matcher', leagues: 'Ligor', news: 'Nyheter', analyst: 'AI-analys', settings: 'Inställningar', search: 'Sök',
  live: 'Live', liveNow: 'Live just nu', today: 'Dagens matcher', favorites: 'Mina lag', upcoming: 'Kommande', results: 'Senaste resultat',
  bigMatches: 'Största matcherna', popularLeagues: 'Populära ligor', aiInsights: 'AI-analyser', follow: 'Följ', following: 'Följer',
  standings: 'Tabell', fixtures: 'Matcher', scorers: 'Skytteliga', assists: 'Assistliga', overview: 'Översikt', stats: 'Statistik',
  lineups: 'Uppställningar', events: 'Händelser', ratings: 'Betyg', tableImpact: 'Tabellpåverkan', analysis: 'Analys', comments: 'Kommentarer',
  squad: 'Trupp', form: 'Form', injuries: 'Skador & avstängningar', coach: 'Tränare', compare: 'Jämför spelare', noData: 'Ingen data',
  source: 'Källa', notLive: 'Ej live', updated: 'Uppdaterad', retry: 'Försök igen', loading: 'Laddar…', yesterday: 'Igår', tomorrow: 'Imorgon',
  todayShort: 'Idag', ask: 'Fråga analytikern', facts: 'Fakta', statistical: 'Statistiska slutsatser', tactical: 'Taktiska tolkningar',
  predictions: 'Prognoser', dataGaps: 'Saknad data', highlights: 'Höjdpunkter', prediction: 'Prognos',
};
type Dict = typeof sv;
const en: Dict = {
  home: 'Home', matches: 'Matches', leagues: 'Leagues', news: 'News', analyst: 'AI Analyst', settings: 'Settings', search: 'Search',
  live: 'Live', liveNow: 'Live now', today: "Today's matches", favorites: 'My teams', upcoming: 'Upcoming', results: 'Latest results',
  bigMatches: 'Biggest matches', popularLeagues: 'Popular leagues', aiInsights: 'AI insights', follow: 'Follow', following: 'Following',
  standings: 'Table', fixtures: 'Fixtures', scorers: 'Top scorers', assists: 'Assists', overview: 'Overview', stats: 'Stats',
  lineups: 'Lineups', events: 'Events', ratings: 'Ratings', tableImpact: 'Table impact', analysis: 'Analysis', comments: 'Commentary',
  squad: 'Squad', form: 'Form', injuries: 'Injuries & suspensions', coach: 'Coach', compare: 'Compare players', noData: 'No data',
  source: 'Source', notLive: 'Not live', updated: 'Updated', retry: 'Retry', loading: 'Loading…', yesterday: 'Yesterday', tomorrow: 'Tomorrow',
  todayShort: 'Today', ask: 'Ask the analyst', facts: 'Facts', statistical: 'Statistical conclusions', tactical: 'Tactical interpretations',
  predictions: 'Predictions', dataGaps: 'Missing data', highlights: 'Highlights', prediction: 'Prediction',
};

export type TKey = keyof Dict;
export function useT() {
  const lang = usePrefs((s) => s.language);
  const d = lang === 'en' ? en : sv;
  return (k: TKey) => d[k];
}
