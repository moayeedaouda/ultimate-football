import { competitionById, type DataHub, type Fixture, isUnavailable, providerLabel, type StandingsView, toICalendar } from '@ufa/core';
import type { Hono } from 'hono';

// ---------------------------------------------------------------------------
// Fansens röster ("Vem vinner?")
// ---------------------------------------------------------------------------

export type VoteChoice = 'home' | 'draw' | 'away';

export interface VoteStore {
  /** Sparar eller ändrar en enhets röst. */
  put(fixtureId: string, deviceId: string, choice: VoteChoice): Promise<void>;
  tally(fixtureId: string): Promise<Record<VoteChoice, number>>;
  get(fixtureId: string, deviceId: string): Promise<VoteChoice | undefined>;
  /** "Radera mina data": tar bort alla röster från enheten. */
  removeDevice(deviceId: string): Promise<void>;
}

export class MemoryVoteStore implements VoteStore {
  private votes = new Map<string, Map<string, VoteChoice>>();
  async put(f: string, d: string, c: VoteChoice) {
    const m = this.votes.get(f) ?? new Map<string, VoteChoice>();
    m.set(d, c);
    this.votes.set(f, m);
  }
  async tally(f: string) {
    const t: Record<VoteChoice, number> = { home: 0, draw: 0, away: 0 };
    for (const c of this.votes.get(f)?.values() ?? []) t[c]++;
    return t;
  }
  async get(f: string, d: string) {
    return this.votes.get(f)?.get(d);
  }
  async removeDevice(d: string) {
    for (const m of this.votes.values()) m.delete(d);
  }
}

/** Supabase/PostgREST-implementation (tabell `match_votes`, se migration 0003). */
export class SupabaseVoteStore implements VoteStore {
  constructor(private url: string, private key: string, private fetchFn: typeof fetch = fetch) {}
  private h(extra: Record<string, string> = {}) {
    return { apikey: this.key, authorization: `Bearer ${this.key}`, 'content-type': 'application/json', ...extra };
  }
  private async req(path: string, init: RequestInit) {
    const res = await this.fetchFn(`${this.url}/rest/v1/${path}`, init);
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
    return res;
  }
  async put(f: string, d: string, c: VoteChoice) {
    await this.req('match_votes?on_conflict=fixture_id,device_id', {
      method: 'POST', headers: this.h({ prefer: 'resolution=merge-duplicates' }),
      body: JSON.stringify({ fixture_id: f, device_id: d, choice: c, updated_at: new Date().toISOString() }),
    });
  }
  async tally(f: string) {
    const res = await this.req(`match_vote_totals?fixture_id=eq.${encodeURIComponent(f)}&select=choice,votes`, { method: 'GET', headers: this.h() });
    const t: Record<VoteChoice, number> = { home: 0, draw: 0, away: 0 };
    for (const r of (await res.json()) as Array<{ choice: VoteChoice; votes: number }>) if (r.choice in t) t[r.choice] = Number(r.votes);
    return t;
  }
  async get(f: string, d: string) {
    const res = await this.req(`match_votes?fixture_id=eq.${encodeURIComponent(f)}&device_id=eq.${encodeURIComponent(d)}&select=choice`, { method: 'GET', headers: this.h() });
    return ((await res.json()) as Array<{ choice: VoteChoice }>)[0]?.choice;
  }
  async removeDevice(d: string) {
    await this.req(`match_votes?device_id=eq.${encodeURIComponent(d)}`, { method: 'DELETE', headers: this.h() });
  }
}

const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const CHOICES = new Set<VoteChoice>(['home', 'draw', 'away']);
const VIEWS = new Set<StandingsView>(['home', 'away', 'form', 'live']);
const SEASON_RE = /^\d{4}(-\d{2})?$/;

/** Röster tas emot fram till avspark. */
function votingOpen(f: Fixture, now: number) {
  return f.status === 'scheduled' && Date.parse(f.kickoff) > now;
}

export interface InsightServices {
  hub: DataHub;
  votes: VoteStore;
  now?: () => number;
}

export function registerInsightRoutes(app: Hono, s: InsightServices) {
  const { hub } = s;
  const now = s.now ?? Date.now;

  app.get('/competitions/:id/table', async (c) => {
    const view = c.req.query('view') as StandingsView;
    const season = c.req.query('season');
    if (!VIEWS.has(view)) return c.json({ error: 'view måste vara home, away, form eller live' }, 400);
    if (season && !SEASON_RE.test(season)) return c.json({ error: 'Ogiltig säsong' }, 400);
    return c.json(await hub.standingsView(c.req.param('id'), view, season));
  });

  app.get('/competitions/:id/history', async (c) => {
    const season = c.req.query('season');
    if (season && !SEASON_RE.test(season)) return c.json({ error: 'Ogiltig säsong' }, 400);
    return c.json(await hub.positionHistory(c.req.param('id'), season));
  });

  app.get('/competitions/:id/simulation', async (c) => c.json(await hub.simulation(c.req.param('id'))));

  app.get('/competitions/:id/bracket', async (c) => {
    const season = c.req.query('season');
    if (season && !SEASON_RE.test(season)) return c.json({ error: 'Ogiltig säsong' }, 400);
    return c.json(await hub.bracket(c.req.param('id'), season));
  });

  app.get('/matches/:id/streaks', async (c) => {
    const md = await hub.matchDetail(c.req.param('id'));
    if (isUnavailable(md)) return c.json(md);
    return c.json(await hub.streaksForMatch(md.data.fixture));
  });

  app.get('/teams/:id/insights', async (c) => c.json(await hub.teamInsights(c.req.param('id'))));

  // --- Kalender ---

  const ics = (body: string, filename: string) =>
    new Response(body, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `inline; filename="${filename}"`, 'cache-control': 'public, max-age=1800' } });

  app.get('/teams/:id/calendar.ics', async (c) => {
    const id = c.req.param('id');
    const [fx, team] = await Promise.all([hub.teamFixtures(id), hub.team(id)]);
    if (isUnavailable(fx)) return c.json(fx, 404);
    const name = isUnavailable(team) ? id : team.data.team.name;
    return ics(toICalendar(fx.data, { name: `${name} – matcher`, source: providerLabel(fx.source.provider) ?? fx.source.provider }), `${slugify(name)}.ics`);
  });

  app.get('/competitions/:id/calendar.ics', async (c) => {
    const id = c.req.param('id');
    const fx = await hub.competitionFixtures(id);
    if (isUnavailable(fx)) return c.json(fx, 404);
    const name = competitionById(id)?.name ?? fx.data[0]?.competition.name ?? id;
    return ics(toICalendar(fx.data, { name, source: providerLabel(fx.source.provider) ?? fx.source.provider }), `${slugify(name)}.ics`);
  });

  // --- Fansens röster ---

  const voteResult = async (f: Fixture, deviceId?: string) => {
    const t = await s.votes.tally(f.id);
    const total = t.home + t.draw + t.away;
    return {
      fixtureId: f.id,
      open: votingOpen(f, now()),
      total,
      counts: t,
      // Andelar visas bara med tillräckligt många röster, annars blir procenten missvisande.
      shares: total >= 10 ? { home: t.home / total, draw: t.draw / total, away: t.away / total } : null,
      mine: deviceId && DEVICE_RE.test(deviceId) ? (await s.votes.get(f.id, deviceId)) ?? null : null,
      note: 'Fansens röster i appen – en opinionsmätning, inte en prognos.',
    };
  };

  app.get('/matches/:id/votes', async (c) => {
    const md = await hub.matchDetail(c.req.param('id'));
    if (isUnavailable(md)) return c.json(md);
    return c.json(await voteResult(md.data.fixture, c.req.query('deviceId')));
  });

  app.post('/matches/:id/votes', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { deviceId?: string; choice?: string } | null;
    if (!body?.deviceId || !DEVICE_RE.test(body.deviceId)) return c.json({ error: 'Ogiltigt deviceId' }, 400);
    if (!body.choice || !CHOICES.has(body.choice as VoteChoice)) return c.json({ error: 'choice måste vara home, draw eller away' }, 400);
    const md = await hub.matchDetail(c.req.param('id'));
    if (isUnavailable(md)) return c.json(md, 404);
    if (!votingOpen(md.data.fixture, now())) return c.json({ error: 'Omröstningen stängde vid avspark.' }, 409);
    await s.votes.put(md.data.fixture.id, body.deviceId, body.choice as VoteChoice);
    return c.json(await voteResult(md.data.fixture, body.deviceId));
  });
}

function slugify(s: string) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'matcher';
}
