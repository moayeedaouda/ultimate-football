import { fold } from './text';

export type SearchKind = 'team' | 'player' | 'competition' | 'fixture' | 'coach' | 'news';

export interface SearchDoc {
  id: string;
  kind: SearchKind;
  title: string;
  subtitle?: string;
  image?: string;
  /** Extra söktermer (alias, förkortningar, t.ex. "MUFC", "Barça"). */
  aliases?: string[];
  /** Popularitet 0..100 – höjer rangordning vid lika träff. */
  weight?: number;
}

interface Indexed extends SearchDoc {
  terms: string[];
}

/**
 * Snabbt prefix-/delsträngsindex som körs i minnet (server) eller på enheten.
 * Diakritik-okänsligt: "malmo" hittar "Malmö FF", "atletico" hittar "Atlético".
 */
export class SearchIndex {
  private index = new Map<string, Indexed>();

  add(docs: SearchDoc[]): void {
    for (const d of docs) {
      const terms = [d.title, ...(d.aliases ?? [])].map(fold);
      this.index.set(`${d.kind}:${d.id}`, { ...d, terms });
    }
  }

  docs(kinds?: SearchKind[]): SearchDoc[] {
    return [...this.index.values()].filter((d) => !kinds || kinds.includes(d.kind)).map(({ terms: _t, ...d }) => d);
  }

  get size(): number {
    return this.index.size;
  }

  search(query: string, opts: { limit?: number; kinds?: SearchKind[] } = {}): SearchDoc[] {
    const q = fold(query);
    if (q.length < 2) return [];
    const words = q.split(/\s+/).filter(Boolean);
    const scored: Array<{ d: Indexed; s: number }> = [];
    for (const d of this.index.values()) {
      if (opts.kinds && !opts.kinds.includes(d.kind)) continue;
      let best = 0;
      for (const t of d.terms) {
        let s = 0;
        if (t === q) s = 100;
        else if (t.startsWith(q)) s = 80;
        else if (t.split(/[\s\-.]+/).some((w) => w.startsWith(q))) s = 65;
        else if (words.length > 1 && words.every((w) => t.includes(w))) s = 55;
        else if (t.includes(q)) s = 40;
        else if (q.length >= 4 && withinOneEdit(q, t.slice(0, q.length))) s = 25;
        best = Math.max(best, s);
      }
      if (best > 0) scored.push({ d, s: best + (d.weight ?? 0) / 10 });
    }
    return scored
      .sort((a, b) => b.s - a.s || a.d.title.localeCompare(b.d.title))
      .slice(0, opts.limit ?? 20)
      .map(({ d: { terms: _t, ...doc } }) => doc);
  }
}

/** Tolerans för ett stavfel (t.ex. "zlatn" → "zlatan"). */
function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
