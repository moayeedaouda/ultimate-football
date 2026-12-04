import type { AvailabilityRecord, BirthdayEntry, Broadcast, Fixture, NewsCluster, Standings, Transfer } from './types';
import { FINISHED_STATUSES, LIVE_STATUSES } from './types';

// ---------------------------------------------------------------------------
// Football Knowledge Graph
// ---------------------------------------------------------------------------

export type NodeKind = 'player' | 'team' | 'competition' | 'coach' | 'match' | 'news';
export interface GraphNode { id: string; kind: NodeKind; label: string; image?: string }
export type EdgeKind = 'plays-for' | 'played-for' | 'competes-in' | 'coached-by' | 'played' | 'mentioned-in' | 'transferred-to' | 'transferred-from' | 'opponent';
export interface GraphEdge { from: string; to: string; kind: EdgeKind; label?: string; date?: string; source: string }

/**
 * Kunskapsgraf som kopplar ihop spelare, klubbar, tränare, tävlingar, matcher och nyheter.
 * Varje kant har en källa (vilken data den bygger på) – inga kopplingar hittas på.
 */
export class KnowledgeGraph {
  readonly nodes = new Map<string, GraphNode>();
  private edges: GraphEdge[] = [];
  private keys = new Set<string>();

  node(n: GraphNode) {
    const prev = this.nodes.get(n.id);
    // En befintlig nod behåller sin typ och sitt namn om den nya uppgiften saknar namn.
    this.nodes.set(n.id, prev ? { ...prev, label: n.label || prev.label, image: n.image ?? prev.image } : n);
  }

  edge(e: GraphEdge) {
    const k = `${e.from}|${e.to}|${e.kind}|${e.date ?? ''}`;
    if (this.keys.has(k)) return;
    this.keys.add(k);
    this.edges.push(e);
  }

  addStandings(st: Standings, competitionName: string, source: string) {
    this.node({ id: st.competitionId, kind: 'competition', label: competitionName });
    for (const r of st.rows) {
      this.node({ id: r.team.id, kind: 'team', label: r.team.name, image: r.team.logo });
      this.edge({ from: r.team.id, to: st.competitionId, kind: 'competes-in', label: `${r.rank}:a ${st.season}`, source });
    }
  }

  addFixtures(fixtures: Fixture[], source: string) {
    for (const f of fixtures) {
      if (!FINISHED_STATUSES.has(f.status) && !LIVE_STATUSES.has(f.status)) continue;
      const label = `${f.home.name} ${f.score.home ?? '-'}–${f.score.away ?? '-'} ${f.away.name}`;
      this.node({ id: f.id, kind: 'match', label });
      this.node({ id: f.home.id, kind: 'team', label: f.home.name, image: f.home.logo });
      this.node({ id: f.away.id, kind: 'team', label: f.away.name, image: f.away.logo });
      this.edge({ from: f.home.id, to: f.id, kind: 'played', date: f.kickoff, source });
      this.edge({ from: f.away.id, to: f.id, kind: 'played', date: f.kickoff, source });
      this.edge({ from: f.home.id, to: f.away.id, kind: 'opponent', date: f.kickoff, label, source });
    }
  }

  addSquad(teamId: string, teamName: string, players: Array<{ id: string; name: string; photo?: string }>, source: string, coach?: { id: string; name: string }) {
    this.node({ id: teamId, kind: 'team', label: teamName });
    for (const p of players) {
      this.node({ id: p.id, kind: 'player', label: p.name, image: p.photo });
      this.edge({ from: p.id, to: teamId, kind: 'plays-for', source });
    }
    if (coach) {
      this.node({ id: coach.id, kind: 'coach', label: coach.name });
      this.edge({ from: teamId, to: coach.id, kind: 'coached-by', source });
    }
  }

  addTransfers(transfers: Transfer[]) {
    for (const t of transfers) {
      if (t.status !== 'confirmed') continue; // Rykten blir aldrig kanter i grafen.
      this.node({ id: t.player.id, kind: 'player', label: t.player.name });
      if (t.to) { this.node({ id: t.to.id, kind: 'team', label: t.to.name }); this.edge({ from: t.player.id, to: t.to.id, kind: 'transferred-to', date: t.date, label: t.type, source: t.source.name }); }
      if (t.from) { this.node({ id: t.from.id, kind: 'team', label: t.from.name }); this.edge({ from: t.player.id, to: t.from.id, kind: 'transferred-from', date: t.date, source: t.source.name }); }
    }
  }

  addCareer(playerId: string, playerName: string, career: Array<{ team: { id: string; name: string; logo?: string }; from?: string; to?: string }>, source: string) {
    this.node({ id: playerId, kind: 'player', label: playerName });
    for (const c of career) {
      this.node({ id: c.team.id, kind: 'team', label: c.team.name, image: c.team.logo });
      this.edge({ from: playerId, to: c.team.id, kind: 'played-for', label: [c.from, c.to].filter(Boolean).join('–'), source });
    }
  }

  addNews(clusters: NewsCluster[]) {
    for (const c of clusters) {
      if (!c.tags.length) continue;
      this.node({ id: c.id, kind: 'news', label: c.headline });
      for (const t of c.tags) if (this.nodes.has(t)) this.edge({ from: t, to: c.id, kind: 'mentioned-in', date: c.updatedAt, source: c.sources.join(', ') });
    }
  }

  /** Grannar till en entitet, grupperade per relation. */
  neighbours(id: string, limit = 30) {
    const out = new Map<EdgeKind, Array<{ node: GraphNode; edge: GraphEdge }>>();
    for (const e of this.edges) {
      if (e.from !== id && e.to !== id) continue;
      const other = this.nodes.get(e.from === id ? e.to : e.from);
      if (!other) continue;
      const list = out.get(e.kind) ?? [];
      list.push({ node: other, edge: e });
      out.set(e.kind, list);
    }
    return {
      node: this.nodes.get(id),
      relations: [...out.entries()].map(([kind, items]) => ({
        kind, label: EDGE_LABELS[kind],
        items: items.sort((a, b) => (b.edge.date ?? '').localeCompare(a.edge.date ?? '')).slice(0, limit),
      })),
    };
  }

  /** Kortaste koppling mellan två entiteter (t.ex. "hur hänger spelare A ihop med klubb B?"). */
  path(a: string, b: string, maxDepth = 4): Array<{ node: GraphNode; via?: GraphEdge }> | null {
    const adj = new Map<string, GraphEdge[]>();
    for (const e of this.edges) {
      if (e.kind === 'opponent') continue;
      (adj.get(e.from) ?? adj.set(e.from, []).get(e.from)!).push(e);
      (adj.get(e.to) ?? adj.set(e.to, []).get(e.to)!).push(e);
    }
    const prev = new Map<string, { id: string; edge: GraphEdge } | null>([[a, null]]);
    let frontier = [a];
    for (let d = 0; d < maxDepth && frontier.length; d++) {
      const next: string[] = [];
      for (const id of frontier) for (const e of adj.get(id) ?? []) {
        const o = e.from === id ? e.to : e.from;
        if (prev.has(o)) continue;
        prev.set(o, { id, edge: e });
        if (o === b) {
          const pathOut: Array<{ node: GraphNode; via?: GraphEdge }> = [];
          let cur: string | undefined = b;
          while (cur) {
            const p = prev.get(cur);
            pathOut.unshift({ node: this.nodes.get(cur)!, via: p?.edge });
            cur = p?.id;
          }
          return pathOut;
        }
        next.push(o);
      }
      frontier = next;
    }
    return null;
  }

  get size() {
    return { nodes: this.nodes.size, edges: this.edges.length };
  }
}

export const EDGE_LABELS: Record<EdgeKind, string> = {
  'plays-for': 'Spelar i', 'played-for': 'Har spelat i', 'competes-in': 'Tävlar i', 'coached-by': 'Tränare', played: 'Matcher',
  'mentioned-in': 'Nyheter', 'transferred-to': 'Övergång till', 'transferred-from': 'Övergång från', opponent: 'Mötta lag',
};

// ---------------------------------------------------------------------------
// Football Timeline och Daily Briefing
// ---------------------------------------------------------------------------

const PREFIX_LABEL: Record<string, string> = { af: 'API-Football', fd: 'football-data.org', of: 'openfootball', demo: 'TESTDATA', sm: 'Sportmonks' };
/** Leverantörens namn utifrån id-prefixet (t.ex. "of:…" → openfootball). */
export function providerLabel(id: string): string | undefined {
  return PREFIX_LABEL[id.split(':')[0] ?? ''];
}

export type TimelineKind = 'result' | 'live' | 'upcoming' | 'news' | 'injury' | 'transfer' | 'birthday' | 'tv';

export interface TimelineItem {
  id: string;
  kind: TimelineKind;
  at: string;
  title: string;
  body?: string;
  entityIds: string[];
  link?: { type: 'match' | 'team' | 'player' | 'news' | 'url'; id: string };
  source: string;
  status?: string;
}

export interface FeedInput {
  fixtures?: Fixture[];
  clusters?: NewsCluster[];
  availability?: AvailabilityRecord[];
  transfers?: Transfer[];
  birthdays?: BirthdayEntry[];
  broadcasts?: Broadcast[];
  sources?: { fixtures?: string };
}

/** Personlig tidslinje: allt som rör följda entiteter, i tidsordning (senaste först). */
export function buildTimeline(input: FeedInput, follow: { teamIds: string[]; playerIds: string[]; competitionIds: string[] }, now = Date.now()): TimelineItem[] {
  const ids = new Set([...follow.teamIds, ...follow.playerIds, ...follow.competitionIds]);
  const rel = (xs: Array<string | undefined>) => xs.some((x) => x && ids.has(x));
  const out: TimelineItem[] = [];
  const fsrc0 = input.sources?.fixtures ?? 'matchdata';
  for (const f of input.fixtures ?? []) {
    // Källan avgörs per match (id-prefixet), eftersom flera leverantörer kan bidra samma dag.
    const fsrc = providerLabel(f.id) ?? fsrc0;
    if (!rel([f.home.id, f.away.id, f.competition.id])) continue;
    const label = `${f.home.name} – ${f.away.name}`;
    if (FINISHED_STATUSES.has(f.status)) out.push({ id: `r:${f.id}`, kind: 'result', at: f.kickoff, title: `${f.home.name} ${f.score.home}–${f.score.away} ${f.away.name}`, body: f.competition.name, entityIds: [f.home.id, f.away.id], link: { type: 'match', id: f.id }, source: fsrc });
    else if (LIVE_STATUSES.has(f.status)) out.push({ id: `l:${f.id}`, kind: 'live', at: new Date(now).toISOString(), title: `LIVE: ${f.home.name} ${f.score.home ?? 0}–${f.score.away ?? 0} ${f.away.name}`, entityIds: [f.home.id, f.away.id], link: { type: 'match', id: f.id }, source: fsrc });
    else if (f.status === 'scheduled' && Date.parse(f.kickoff) - now < 7 * 86_400_000) out.push({ id: `u:${f.id}`, kind: 'upcoming', at: f.kickoff, title: label, body: f.competition.name, entityIds: [f.home.id, f.away.id], link: { type: 'match', id: f.id }, source: fsrc });
  }
  for (const c of input.clusters ?? []) {
    if (!rel(c.tags)) continue;
    out.push({ id: `n:${c.id}`, kind: 'news', at: c.updatedAt, title: c.headline, body: `${c.sources.length} källa(or)`, entityIds: c.tags, link: { type: 'news', id: c.id }, source: c.sources.join(', '), status: c.status });
  }
  for (const a of input.availability ?? []) {
    if (!rel([a.player.id, a.team?.id])) continue;
    out.push({ id: `i:${a.id}`, kind: 'injury', at: a.updatedAt, title: `${a.player.name}: ${a.status === 'back-squad' ? 'tillbaka i truppen' : a.reason ?? a.status}`, entityIds: [a.player.id, a.team?.id ?? ''], link: { type: 'player', id: a.player.id }, source: a.source.name, status: a.status });
  }
  for (const t of input.transfers ?? []) {
    if (!rel([t.player.id, t.from?.id, t.to?.id])) continue;
    out.push({ id: `t:${t.id}`, kind: 'transfer', at: t.date ?? t.source.fetchedAt, title: `${t.player.name}: ${t.from?.name ?? '?'} → ${t.to?.name ?? '?'}`, body: t.type, entityIds: [t.player.id], link: { type: 'player', id: t.player.id }, source: t.source.name, status: t.status });
  }
  for (const b of input.birthdays ?? []) {
    if (!rel([b.player.id, b.team?.id])) continue;
    out.push({ id: `b:${b.player.id}:${b.date}`, kind: 'birthday', at: `${b.date}T08:00:00.000Z`, title: `${b.player.name} fyller ${b.turns}`, entityIds: [b.player.id], link: { type: 'player', id: b.player.id }, source: 'spelardata' });
  }
  for (const b of input.broadcasts ?? []) {
    if (b.status !== 'confirmed' || !b.fixtureId) continue;
    const f = input.fixtures?.find((x) => x.id === b.fixtureId);
    if (!f || !rel([f.home.id, f.away.id, f.competition.id])) continue;
    out.push({ id: `tv:${b.id}`, kind: 'tv', at: b.broadcastStart ?? f.kickoff, title: `${f.home.name} – ${f.away.name} visas i ${b.channel.name}`, entityIds: [f.home.id, f.away.id], link: { type: 'match', id: f.id }, source: b.source.name });
  }
  // Kommande först (närmast överst), därefter det som hänt – senaste först.
  const t = (x: TimelineItem) => Date.parse(x.at);
  const future = out.filter((x) => t(x) > now).sort((a, b) => t(a) - t(b));
  const past = out.filter((x) => t(x) <= now).sort((a, b) => t(b) - t(a));
  return [...future, ...past];
}

export interface Briefing {
  date: string;
  sections: Array<{ key: string; title: string; items: TimelineItem[] }>;
  empty: boolean;
}

/** Football Daily Briefing: dagens viktigaste, uppdelat i avsnitt. Bara verkliga, källbelagda poster. */
export function dailyBriefing(input: FeedInput, follow: { teamIds: string[]; playerIds: string[]; competitionIds: string[] }, now = Date.now()): Briefing {
  const items = buildTimeline(input, follow, now);
  const day = new Date(now).toISOString().slice(0, 10);
  const since = now - 30 * 3_600_000;
  const sec = (key: string, title: string, f: (i: TimelineItem) => boolean, limit = 6) => ({ key, title, items: items.filter(f).slice(0, limit) });
  const sections = [
    sec('live', 'Pågår nu', (i) => i.kind === 'live'),
    sec('results', 'Senaste resultat', (i) => i.kind === 'result' && Date.parse(i.at) >= since),
    sec('today', 'Idag', (i) => i.kind === 'upcoming' && i.at.slice(0, 10) === day),
    sec('tv', 'På TV idag', (i) => i.kind === 'tv' && i.at.slice(0, 10) === day),
    sec('news', 'Viktigaste nyheterna', (i) => i.kind === 'news' && Date.parse(i.at) >= since),
    sec('injuries', 'Skadeläget', (i) => i.kind === 'injury'),
    sec('transfers', 'Övergångar', (i) => i.kind === 'transfer' && Date.parse(i.at) >= now - 7 * 86_400_000),
    sec('birthdays', 'Fyller år idag', (i) => i.kind === 'birthday' && i.at.slice(0, 10) === day),
    sec('next', 'Kommande', (i) => i.kind === 'upcoming' && i.at.slice(0, 10) > day, 4),
  ].filter((s) => s.items.length);
  return { date: day, sections, empty: sections.length === 0 };
}
