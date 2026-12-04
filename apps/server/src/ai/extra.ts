import type Anthropic from '@anthropic-ai/sdk';
import type { NewsCluster, SavedXI, XIAnalysis } from '@ufa/core';
import { analystModel } from './analyst.js';

/**
 * Mindre AI-uppgifter med strukturerat svar:
 *  - sammanfattning av ett nyhetskluster med källhänvisning per mening
 *  - analys av en egen startelva (styrkor, svagheter, balans)
 * Modellen får bara det underlag vi skickar – och svar som saknar giltig källa tas bort.
 */

async function structured<T>(client: Pick<Anthropic, 'beta'>, system: string, user: string, schema: Record<string, unknown>): Promise<T> {
  const res = await client.beta.messages.create({
    model: analystModel(),
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: user }],
  });
  if (res.stop_reason === 'refusal') throw new Error('AI-modellen avböjde.');
  const text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text) as T;
}

export interface ClusterSummary {
  sentences: Array<{ text: string; sources: number[] }>;
  perspectives: Array<{ source: string; angle: string }>;
  status: string;
  model: string;
  /** Meningar som togs bort för att de saknade giltig källa. */
  removed: number;
}

export async function summarizeCluster(client: Pick<Anthropic, 'beta'>, c: NewsCluster): Promise<ClusterSummary> {
  const items = c.items.slice(0, 8);
  const material = items.map((it, i) => `[${i + 1}] ${it.source} (${it.publishedAt}, status: ${it.status ?? 'report'})\nRubrik: ${it.title}\nUtdrag: ${it.summary ?? '–'}`).join('\n\n');
  const schema = {
    type: 'object', additionalProperties: false, required: ['sentences', 'perspectives'],
    properties: {
      sentences: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'sources'], properties: { text: { type: 'string' }, sources: { type: 'array', items: { type: 'integer' } } } } },
      perspectives: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['source', 'angle'], properties: { source: { type: 'string' }, angle: { type: 'string' } } } },
    },
  };
  const out = await structured<{ sentences: ClusterSummary['sentences']; perspectives: ClusterSummary['perspectives'] }>(
    client,
    `Du sammanfattar fotbollsnyheter på svenska. Använd ENDAST rubrikerna och utdragen nedan – inget annat.
Skriv 2–4 korta meningar. Varje mening ska ange vilka källnummer ([1], [2] …) den bygger på i "sources".
Om källor har status rumour eller report: skriv tydligt att uppgiften inte är bekräftad ("enligt …", "uppges"). Gör aldrig ett rykte till ett faktum.
Citera inte långa stycken; formulera med egna ord. Under "perspectives": hur källorna skiljer sig i vinkel, om de gör det.`,
    material,
    schema,
  );
  const valid = out.sentences.filter((s) => s.sources.length > 0 && s.sources.every((n) => Number.isInteger(n) && n >= 1 && n <= items.length));
  return {
    sentences: valid,
    perspectives: out.perspectives.filter((p) => items.some((i) => i.source === p.source)),
    status: c.status,
    model: analystModel(),
    removed: out.sentences.length - valid.length,
  };
}

export interface XIAiAnalysis {
  summary: string;
  strengths: string[];
  weaknesses: string[];
  balance: string;
  suggestions: string[];
}

export async function analyzeXIWithAI(client: Pick<Anthropic, 'beta'>, xi: SavedXI, analysis: XIAnalysis): Promise<XIAiAnalysis> {
  const players = Object.entries(xi.players).map(([slot, p]) => `${slot}: ${p.name} (${p.position ?? 'okänd position'}${p.team ? `, ${p.team.name}` : ''}${p.stats ? `, säsong: ${p.stats.goals ?? '–'} mål, ${p.stats.assists ?? '–'} assist, betyg ${p.stats.rating ?? '–'}` : ''})`).join('\n');
  const schema = {
    type: 'object', additionalProperties: false, required: ['summary', 'strengths', 'weaknesses', 'balance', 'suggestions'],
    properties: { summary: { type: 'string' }, strengths: { type: 'array', items: { type: 'string' } }, weaknesses: { type: 'array', items: { type: 'string' } }, balance: { type: 'string' }, suggestions: { type: 'array', items: { type: 'string' } } },
  };
  return structured<XIAiAnalysis>(
    client,
    `Du är taktikanalytiker. Analysera användarens startelva på svenska: styrkor, svagheter, balans (försvar/mittfält/anfall, bredd, positionspassning) och förslag.
Använd bara underlaget nedan. Allt är tolkningar – skriv inte nya statistikuppgifter om spelarna utöver de som anges. Om statistik saknas, säg det.`,
    `Formation: ${xi.formation}\nSpelare:\n${players}\n\nDeterministisk analys från appen:\n${JSON.stringify(analysis)}`,
    schema,
  );
}
