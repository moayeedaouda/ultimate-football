import Anthropic from '@anthropic-ai/sdk';
import { type DataHub } from '@ufa/core';
import { ANALYST_TOOLS, runTool, type ToolContext } from './tools.js';

/**
 * AI-fotbollsanalytikern. Modellen får ENDAST svara på faktafrågor utifrån data som hämtas via
 * verktygen (vårt datalager) – aldrig ur minnet. Svaret är strukturerat så att appen kan visa
 * fakta, statistiska slutsatser, taktiska tolkningar och prognoser separat.
 *
 * Efterkontroll: fakta som inte kan kopplas till ett faktiskt genomfört verktygsanrop tas bort
 * och redovisas som dataluckor, så att hallucinerade "fakta" aldrig visas som fakta.
 */

/** Modellen anges i serverns .env (AI_MODEL) – se apps/server/.env.example. */
export const analystModel = (): string => process.env.AI_MODEL ?? '';

export interface AnalystAnswer {
  summary: string;
  facts: Array<{ text: string; source: string; asOf?: string }>;
  statistical: Array<{ text: string; basis: string }>;
  tactical: Array<{ text: string; basis: string }>;
  predictions: Array<{ text: string; uncertainty: string }>;
  /** Spekulation/rykten – alltid märkt, aldrig fakta. */
  speculation: Array<{ text: string; basis: string }>;
  dataGaps: string[];
  /** Verktygsanrop som gjordes (för transparens i UI). */
  toolsUsed: string[];
  model: string;
}

export interface AskInput {
  question: string;
  /** Sammanhang från skärmen användaren står på. */
  context?: { fixtureId?: string; teamId?: string; playerId?: string; competitionId?: string };
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  language?: 'sv' | 'en';
}

const ANSWER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'facts', 'statistical', 'tactical', 'predictions', 'speculation', 'dataGaps'],
  properties: {
    summary: { type: 'string', description: 'Kort svar på frågan (2–4 meningar).' },
    facts: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['text', 'source', 'asOf'],
        properties: {
          text: { type: 'string' },
          source: { type: 'string', description: 'Verktyget som datan kom från, t.ex. get_match_detail, följt av datakällan, t.ex. "get_match_detail (api-football)".' },
          asOf: { type: 'string', description: 'Tidpunkt då datan hämtades (fetchedAt) eller uppdaterades, om verktyget anger den; annars tom sträng.' },
        },
      },
    },
    statistical: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['text', 'basis'], properties: { text: { type: 'string' }, basis: { type: 'string' } } },
    },
    tactical: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['text', 'basis'], properties: { text: { type: 'string' }, basis: { type: 'string' } } },
    },
    predictions: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['text', 'uncertainty'], properties: { text: { type: 'string' }, uncertainty: { type: 'string' } } },
    },
    speculation: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['text', 'basis'], properties: { text: { type: 'string' }, basis: { type: 'string', description: 'Vad spekulationen bygger på, t.ex. "rykte i <källa>".' } } },
    },
    dataGaps: { type: 'array', items: { type: 'string' } },
  },
} as const;

const SYSTEM = `Du är fotbollsanalytikern i appen "Ultimate Football". Du analyserar matcher, lag, spelare och ligor för både vanliga fans och tränare/analytiker.

Grundregler (får aldrig brytas):
1. Matchhändelser, resultat, statistik, tabeller, skador, avstängningar och uppställningar får ENDAST komma från verktygen. Använd aldrig ditt eget minne för sådana uppgifter – din träningsdata är inaktuell.
2. Om verktygen inte levererar något (t.ex. xG, händelser eller skador saknas i datakällan) säger du det och listar det under dataGaps. Gissa aldrig.
3. Skilj strikt mellan:
   - facts: direkt avläst ur verktygsdata. Ange verktygets namn som source.
   - statistical: slutsatser du räknar ut eller drar ur siffrorna (t.ex. "5 mål på 3 matcher = 1,67/match"). Ange underlaget i basis.
   - tactical: tolkningar av spelstil/taktik. Markera att de är tolkningar och vilket underlag de vilar på (formation, bollinnehav, skottfördelning osv.). Allmän fotbollskunskap får användas här, men aldrig som fakta om den aktuella matchen.
   - predictions: framtidsbedömningar. Använd get_prediction; visa endast sannolikheter som verktyget returnerar (om modellen inte är validerad finns inga sannolikheter – säg det). Beskriv alltid osäkerheten. Presentera aldrig något som garanterat.
4. Hämta data först. Om användaren nämner ett lag/en spelare utan id, använd search_entities för att hitta id.
5. Ange källa och tidpunkt: för varje faktum, skriv verktyget och datakällan i source och hämtningstiden (fetchedAt) i asOf. Nämn om källan inte är live.
8. Rykten och obekräftade uppgifter (nyheter med status rumour/report, skador med status reported) får ALDRIG läggas under facts – de hör hemma under speculation, märkta med källa. Ett rykte blir aldrig ett faktum.
9. TV-sändningar, kommentatorer och programtider får endast komma från get_tv_guide/where_to_watch. Saknas uppgift: säg "sändning ej bekräftad".
10. Betyg kommer från get_match_ratings och ska förklaras med faktorerna bakom; hitta inte på betyg.
11. Data märkt TESTDATA (källa "demo") är påhittad – säg det tydligt om den används.
6. Svara på samma språk som frågan (svenska som standard). Var konkret, kortfattad och pedagogisk.
7. Ge inga spel- eller betting-råd.`;

export class FootballAnalyst {
  constructor(
    private hubOrCtx: DataHub | ToolContext,
    private client: Pick<Anthropic, 'beta'> = new Anthropic(),
    private opts: { maxToolRounds?: number; now?: () => Date } = {},
  ) {}

  async ask(input: AskInput): Promise<AnalystAnswer> {
    const now = this.opts.now?.() ?? new Date();
    const ctx = input.context ?? {};
    const contextLines = [
      `Dagens datum: ${now.toISOString().slice(0, 10)}`,
      ctx.fixtureId && `Användaren tittar på match: ${ctx.fixtureId}`,
      ctx.teamId && `Användaren tittar på lag: ${ctx.teamId}`,
      ctx.playerId && `Användaren tittar på spelare: ${ctx.playerId}`,
      ctx.competitionId && `Användaren tittar på tävling: ${ctx.competitionId}`,
    ].filter(Boolean).join('\n');

    const messages: Anthropic.Beta.BetaMessageParam[] = [
      ...(input.history ?? []).slice(-8).map((h) => ({ role: h.role, content: h.content })),
      { role: 'user', content: `${contextLines}\n\nFråga: ${input.question}` },
    ];
    const toolsUsed: string[] = [];
    const maxRounds = this.opts.maxToolRounds ?? 8;

    for (let round = 0; round <= maxRounds; round++) {
      const response = await this.client.beta.messages.create({
        model: analystModel(),
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: ANSWER_SCHEMA as unknown as Record<string, unknown> } },
        cache_control: { type: 'ephemeral' },
        system: SYSTEM,
        tools: ANALYST_TOOLS,
        messages,
      });

      if (response.stop_reason === 'refusal') {
        throw new AnalystError('Frågan kunde inte besvaras av AI-modellen.', 'refusal');
      }

      if (response.stop_reason === 'tool_use') {
        messages.push({ role: 'assistant', content: response.content });
        const uses = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
        const results = await Promise.all(
          uses.map(async (u): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
            toolsUsed.push(u.name);
            try {
              const out = await runTool(this.hubOrCtx, u.name, u.input as Record<string, unknown>);
              return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out) };
            } catch (e) {
              return { type: 'tool_result', tool_use_id: u.id, content: `Fel: ${(e as Error).message}`, is_error: true };
            }
          }),
        );
        messages.push({ role: 'user', content: results });
        continue;
      }

      if (response.stop_reason === 'max_tokens') throw new AnalystError('Svaret blev för långt.', 'max_tokens');

      const text = response.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('');
      let parsed: Omit<AnalystAnswer, 'toolsUsed' | 'model'>;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new AnalystError('AI-svaret kunde inte tolkas.', 'bad-output');
      }
      return { ...groundFacts({ ...parsed, speculation: parsed.speculation ?? [] }, toolsUsed), toolsUsed: [...new Set(toolsUsed)], model: response.model };
    }
    throw new AnalystError('För många dataanrop – försök med en mer specifik fråga.', 'too-many-rounds');
  }
}

/** Tar bort "fakta" som inte kommer från ett verkligt verktygsanrop i den här konversationen. */
export function groundFacts<T extends Pick<AnalystAnswer, 'facts' | 'dataGaps'>>(a: T, toolsUsed: string[]): T {
  const used = new Set(toolsUsed);
  const kept = a.facts.filter((f) => [...used].some((t) => f.source.includes(t)));
  const dropped = a.facts.length - kept.length;
  return {
    ...a,
    facts: kept,
    dataGaps: dropped > 0 ? [...a.dataGaps, `${dropped} påstående(n) togs bort eftersom de inte kunde beläggas med data från källan.`] : a.dataGaps,
  };
}

export class AnalystError extends Error {
  constructor(message: string, readonly code: 'refusal' | 'max_tokens' | 'bad-output' | 'too-many-rounds' | 'not-configured') {
    super(message);
  }
}
