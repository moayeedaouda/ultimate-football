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

const GENERIC_TAIL = /\s+(United|City|Town|Hotspur|Albion|Wanderers|Athletic|Rovers|County|Forest|Villa|Palace|& Hove Albion|Hove Albion)$/i;

/**
 * Korta, entydiga namn för en grupp lag (t.ex. i en tabellkurva där plats saknas):
 * "Brighton & Hove Albion FC" → "Brighton", "Newcastle United FC" → "Newcastle". Ett suffix tas
 * bara bort om resultatet fortfarande är unikt i gruppen; annars förkortas första ordet
 * ("Manchester City" / "Manchester United" → "Man City" / "Man United"). Ord som "Villa" och
 * "Palace" behålls när de skulle lämna ett tvetydigt ortsnamn ("Aston", "Crystal").
 */
export function compactTeamNames(names: string[], maxLen = 14): Map<string, string> {
  const base = names.map((n) => shortClubName(n));
  const out = new Map<string, string>();
  const keepTail = /^(Aston|Crystal|West|Nottingham)$/i;
  const firstPass = base.map((b) => {
    const m = GENERIC_TAIL.exec(b);
    if (!m) return b;
    const head = b.slice(0, m.index).trim();
    return keepTail.test(head) ? b : head;
  });
  names.forEach((n, i) => {
    const cand = firstPass[i]!;
    const clash = firstPass.filter((x) => x.toLowerCase() === cand.toLowerCase()).length > 1;
    let label = clash ? base[i]! : cand;
    const words0 = label.split(/\s+/);
    // "Nottingham Forest" är för långt men "Forest" är entydigt och etablerat.
    if (!clash && label.length > maxLen && words0.length === 2 && keepTail.test(words0[0]!)) label = words0[1]!;
    if (clash || label.length > maxLen) {
      const words = label.split(/\s+/);
      if (words.length > 1 && words[0]!.length > 4) label = `${words[0]!.slice(0, 3)} ${words.slice(1).join(' ')}`;
    }
    if (label.length > maxLen) label = `${label.slice(0, maxLen - 1).trimEnd()}…`;
    out.set(n, label);
  });
  return out;
}
