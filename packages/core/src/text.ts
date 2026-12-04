/** Normaliserar text för sökning/matchning: gemener, utan diakritiska tecken (å→a, ö→o, é→e). */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .trim();
}

export function slug(s: string): string {
  return fold(s).replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

const CLUB_AFFIXES = /\b(fc|afc|cf|sc|ac|ss|ssc|as|us|rc|cd|ud|sd|rcd|ca|vfl|vfb|tsg|fsv|sv|bv|bsc|1\.)\b/g;

/** Kort visningsnamn för klubb, t.ex. "Arsenal FC" → "Arsenal". Förlorar aldrig hela namnet. */
export function shortClubName(name: string): string {
  const stripped = name.replace(/\s+(FC|AFC|CF)$/i, '').replace(/^(FC|AFC|CF)\s+/i, '').trim();
  return stripped || name;
}

/** Nyckel för att matcha samma klubb mellan källor ("Brighton & Hove Albion FC" ≈ "Brighton"). */
export function clubKey(name: string): string {
  return fold(name).replace(/&/g, ' ').replace(CLUB_AFFIXES, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}
