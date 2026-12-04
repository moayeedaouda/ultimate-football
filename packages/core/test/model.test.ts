import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { backtest, fitModel, observationsFromFixtures, predict, rps } from '../src/prediction';
import { OpenFootballProvider } from '../src/providers/openFootball';
import type { FetchLike } from '../src/providers/provider';

const load = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'));
const fetchMock: FetchLike = async (url) => {
  const body = url.includes('2024-25') ? load('of-en1-2024-25.json') : load('of-en1-2025-26.json');
  return { ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => '' };
};

describe('prognosmodell', () => {
  it('RPS: perfekt prognos = 0, helt fel = 1', () => {
    expect(rps([1, 0, 0], 0)).toBe(0);
    expect(rps([0, 0, 1], 0)).toBe(1);
  });

  it('sannolikheter summerar till 1 och starkare lag favoriseras', () => {
    const obs = [];
    for (let i = 0; i < 40; i++) {
      obs.push({ t: i * 86_400_000 * 7, home: 'strong', away: 'weak', hg: 3, ag: 0 });
      obs.push({ t: i * 86_400_000 * 7 + 1, home: 'weak', away: 'strong', hg: 0, ag: 2 });
      obs.push({ t: i * 86_400_000 * 7 + 2, home: 'mid', away: 'weak', hg: 1, ag: 1 });
      obs.push({ t: i * 86_400_000 * 7 + 3, home: 'strong', away: 'mid', hg: 2, ag: 1 });
    }
    const params = fitModel(obs, 400 * 86_400_000);
    const p = predict(params, 'strong', 'weak')!;
    const sum = p.probabilities.home + p.probabilities.draw + p.probabilities.away;
    expect(sum).toBeCloseTo(1, 6);
    expect(p.probabilities.home).toBeGreaterThan(0.7);
    expect(p.expectedGoals.home).toBeGreaterThan(p.expectedGoals.away);
    expect(predict(params, 'strong', 'unknown-team')).toBeNull();
  });

  it('walk-forward-backtest på riktig Premier League-data slår baslinjen (validerad)', async () => {
    const p = new OpenFootballProvider({ fetch: fetchMock });
    const fx = [...(await p.competitionFixtures('premier-league', '2024-25')), ...(await p.competitionFixtures('premier-league', '2025-26'))];
    const obs = observationsFromFixtures(fx);
    expect(obs.length).toBe(760);
    const res = backtest(obs);
    // Skriv ut resultatet så att valideringen kan granskas.
    console.log('Backtest PL 24/25+25/26:', JSON.stringify({ n: res.matches, model: res.model, baseline: res.baseline }));
    expect(res.matches).toBeGreaterThan(500);
    expect(res.model.rps).toBeLessThan(res.baseline.rps);
    expect(res.validated).toBe(true);
  }, 60_000);

  it('validerar inte med för få matcher', () => {
    const obs = Array.from({ length: 120 }, (_, i) => ({ t: i * 86_400_000, home: `t${i % 6}`, away: `t${(i + 1) % 6}`, hg: i % 3, ag: (i + 1) % 2 }));
    expect(backtest(obs).validated).toBe(false);
  });
});
