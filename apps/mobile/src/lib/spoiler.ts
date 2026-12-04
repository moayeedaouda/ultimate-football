import { usePrefs } from './store';

/**
 * Spoilerfritt läge: ett resultat (även pågående) döljs tills användaren trycker fram det för
 * just den matchen. Gäller matchrader, matchkort, matchsidan, utslagsträd och tidslinjen.
 */
export function useSpoiler(fixture: { id: string; score?: { home: number | null } } | undefined) {
  const on = usePrefs((s) => s.spoilerFree);
  const revealed = usePrefs((s) => (fixture ? s.revealed.includes(fixture.id) : false));
  const reveal = usePrefs((s) => s.reveal);
  const hasScore = !!fixture && (fixture.score ? fixture.score.home !== null : true);
  return { hidden: on && hasScore && !revealed, reveal: () => fixture && reveal(fixture.id) };
}

/** Tar bort "2–1" ur en text som "Arsenal 2–1 Chelsea". */
export function stripScore(text: string): string {
  return text.replace(/\s\d+\s?[–-]\s?\d+\s/, ' – ').replace(/^LIVE: /, 'LIVE: ');
}
