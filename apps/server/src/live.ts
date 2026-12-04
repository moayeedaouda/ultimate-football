import {
  type Alert, type DataHub, DedupStore, diffSnapshots, type Fixture, FINISHED_STATUSES, isUnavailable, LIVE_STATUSES, type MatchSnapshot, rateMatch, ratingAlerts, shouldNotify,
} from '@ufa/core';
import type { ExpoPushSender } from './push.js';
import type { DeviceStore } from './store.js';

type Listener = (fixtures: Fixture[], meta: { source: string; fetchedAt: string }) => void;

/**
 * Pollar livekällan i leverantörens takt (t.ex. 15 s för API-Football), sänder uppdateringar
 * till anslutna klienter (SSE) och skickar pushnotiser för följda lag/spelare/ligor.
 * Pollar bara när någon lyssnar eller någon enhet har notiser aktiverade (sparar API-kvot/batteri).
 */
export class LiveService {
  private snapshots = new Map<string, MatchSnapshot>();
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private dedup = new DedupStore();
  private running = false;

  constructor(
    private hub: DataHub,
    private devices: DeviceStore,
    private push: ExpoPushSender | undefined,
    private intervalMs: number,
  ) {}

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    this.ensureRunning();
    return () => { this.listeners.delete(l); };
  }

  ensureRunning() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    void this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** En pollningsrunda. Exporterad för tester. */
  async tick(): Promise<Alert[]> {
    if (this.running) return [];
    this.running = true;
    try {
      const devices = await this.devices.all();
      if (this.listeners.size === 0 && devices.length === 0) { this.stop(); return []; }
      const live = await this.hub.liveFixtures();
      if (isUnavailable(live)) return [];
      for (const l of this.listeners) l(live.data, { source: live.source.provider, fetchedAt: live.source.fetchedAt });

      // Hämta händelser endast för matcher som någon följer (sparar anrop).
      const followed = new Set(devices.flatMap((d) => [...d.prefs.followedTeams, ...d.prefs.followedCompetitions]));
      const alerts: Alert[] = [];
      const isRelevant = (f: Fixture) => followed.has(f.home.id) || followed.has(f.away.id) || followed.has(f.competition.id);
      // Seeda dagens schemalagda matcher för följda lag så att avspark och startelvor kan upptäckas.
      const today = await this.hub.fixturesByDate(new Date().toISOString().slice(0, 10));
      if (!isUnavailable(today)) {
        for (const f of today.data) if (f.status === 'scheduled' && isRelevant(f) && !this.snapshots.has(f.id)) this.snapshots.set(f.id, { fixture: f });
      }
      const liveIds = new Set(live.data.map((f) => f.id));
      // Matcher som just tagit slut försvinner från live-listan; hämta dem en sista gång för slutsignal.
      const ended = [...this.snapshots.entries()].filter(([id, snap]) => !liveIds.has(id) && LIVE_STATUSES.has(snap.fixture.status)).map(([id]) => id);
      // Schemalagda följda matcher: kontrollera uppställningar inom 75 min före avspark.
      const soon = [...this.snapshots.values()].filter((s) => s.fixture.status === 'scheduled' && !s.hasLineups && Date.parse(s.fixture.kickoff) - Date.now() < 75 * 60_000 && !liveIds.has(s.fixture.id));
      const toCheck: Fixture[] = [...live.data, ...soon.map((s) => s.fixture)];
      for (const id of ended) {
        const md = await this.hub.matchDetail(id);
        if (!isUnavailable(md)) toCheck.push(md.data.fixture);
      }
      for (const f of toCheck) {
        const relevant = isRelevant(f);
        let snap: MatchSnapshot = { fixture: f };
        if (relevant) {
          const md = await this.hub.matchDetail(f.id);
          if (!isUnavailable(md)) {
            snap = { fixture: { ...f, ...md.data.fixture }, events: md.data.events, hasLineups: !!md.data.lineups?.length };
            // Efter slutsignal: betyg för följda spelare (endast om källan har spelarstatistik).
            if (FINISHED_STATUSES.has(md.data.fixture.status) && md.data.players?.length && this.snapshots.has(f.id)) {
              alerts.push(...ratingAlerts(md.data.fixture, rateMatch(md.data).players));
            }
          }
        }
        alerts.push(...diffSnapshots(this.snapshots.get(f.id), snap));
        if (liveIds.has(f.id) || snap.fixture.status === 'scheduled') this.snapshots.set(f.id, snap);
        else this.snapshots.delete(f.id);
      }
      await this.publish(alerts);
      return alerts;
    } finally {
      this.running = false;
    }
  }

  /** Skickar notiser till enheter som följer berörda entiteter – en gång per (enhet, nyckel). */
  async publish(alerts: Alert[]) {
    if (!this.push || alerts.length === 0) return;
    const devices = await this.devices.all();
    const msgs = [];
    for (const a of alerts) {
      for (const d of devices) {
        if (shouldNotify(a, d.prefs) && this.dedup.claim(d.id, a.key)) {
          msgs.push({ to: d.pushToken, title: a.title, body: a.body, data: { fixtureId: a.fixtureId, type: a.type }, collapseId: a.type === 'goal' ? undefined : a.key });
        }
      }
    }
    if (!msgs.length) return;
    const res = await this.push.send(msgs);
    for (const t of res.invalidTokens) await this.devices.removeByToken(t);
  }
}
