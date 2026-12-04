import {
  type Alert, availabilityAlerts, type AvailabilityRecord, birthdayAlerts, type DataHub, diffAvailability, isUnavailable, newsAlerts,
  nextMatchAlerts, transferAlerts, type Transfer, tvAlerts, upcomingBirthdays,
} from '@ufa/core';
import type { LiveService } from './live.js';
import type { NewsService } from './news.js';
import type { DeviceStore } from './store.js';
import type { TvService } from './tv.js';

/**
 * Notiser utanför själva matcherna: skador/comeback, bekräftade övergångar, nya artiklar om
 * följda lag, TV-sändningar, födelsedagar och nästa match. Körs med jämna mellanrum och endast
 * för lag som någon enhet följer. Dedup sker i LiveService.publish (samma nyckel skickas aldrig två gånger).
 */
export class DigestService {
  private availability = new Map<string, AvailabilityRecord[]>();
  private transfers = new Map<string, Set<string>>();
  private seenClusters = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private lastDaily = '';

  constructor(private hub: DataHub, private devices: DeviceStore, private live: LiveService, private news: NewsService, private tv: TvService) {}

  start(intervalMs = 15 * 60_000) {
    if (this.timer) return;
    this.timer = setInterval(() => void this.run().catch(() => undefined), intervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async run(now = new Date()): Promise<Alert[]> {
    const devices = await this.devices.all();
    const teams = [...new Set(devices.flatMap((d) => d.prefs.followedTeams))].slice(0, 50);
    if (!teams.length) return [];
    const alerts: Alert[] = [];

    // Skador och comeback (diff mot förra hämtningen; första hämtningen ger inga notiser).
    for (const t of teams) {
      const r = await this.hub.availability(t);
      if (isUnavailable(r)) continue;
      const prev = this.availability.get(t);
      if (prev) alerts.push(...availabilityAlerts(diffAvailability(prev, r.data)));
      this.availability.set(t, r.data);
    }
    // Bekräftade övergångar.
    for (const t of teams) {
      const r = await this.hub.transfers(t);
      if (isUnavailable(r)) continue;
      const seen = this.transfers.get(t);
      const recent = r.data.filter((x: Transfer) => x.date && Date.parse(x.date) > now.getTime() - 14 * 86_400_000);
      if (seen) alerts.push(...transferAlerts(recent.filter((x) => !seen.has(x.id))));
      this.transfers.set(t, new Set(r.data.map((x) => x.id)));
    }
    // Nya nyhetskluster om följda lag (en notis per händelse, inte per artikel).
    if (this.news.configured) {
      const clusters = await this.news.clusters();
      const fresh = clusters.filter((c) => !this.seenClusters.has(c.id) && Date.parse(c.updatedAt) > now.getTime() - 6 * 3_600_000);
      if (this.seenClusters.size) alerts.push(...newsAlerts(fresh, teams));
      for (const c of clusters) this.seenClusters.add(c.id);
    }
    // Nästa match inom 24 h.
    const day = now.toISOString().slice(0, 10);
    const tomorrow = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
    const fx = (await Promise.all([day, tomorrow].map((d) => this.hub.fixturesByDate(d)))).flatMap((r) => (isUnavailable(r) ? [] : r.data));
    const followedFx = fx.filter((f) => teams.includes(f.home.id) || teams.includes(f.away.id));
    alerts.push(...nextMatchAlerts(followedFx, now.getTime()));

    // En gång per dag: TV-sändningar idag och födelsedagar.
    if (this.lastDaily !== day) {
      this.lastDaily = day;
      if (this.tv.configured) {
        const { broadcasts } = await this.tv.broadcasts(day);
        alerts.push(...tvAlerts(broadcasts, followedFx));
      }
      const squads = await Promise.all(teams.slice(0, 20).map((t) => this.hub.squadPlayers(t)));
      const players = squads.flatMap((r) => (isUnavailable(r) ? [] : r.data));
      alerts.push(...birthdayAlerts(upcomingBirthdays(players, now, 1), day));
    }
    await this.live.publish(alerts);
    return alerts;
  }
}
