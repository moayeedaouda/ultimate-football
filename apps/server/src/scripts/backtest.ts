import { COMPETITIONS, DataHub } from '@ufa/core';
import { buildProviders, loadConfig } from '../config.js';

/** Kör walk-forward-validering av prognosmodellen för alla täckta ligor och skriver ut resultatet. */
const hub = new DataHub(buildProviders(loadConfig()));
const leagues = COMPETITIONS.filter((c) => c.type === 'league' && hub.providers.some((p) => p.supportsCompetition(c.id)));
console.log('Tävling'.padEnd(18), 'Matcher', 'RPS modell', 'RPS bas', 'LogLoss', 'Träff%', 'Validerad');
for (const c of leagues) {
  const r = await hub.validation(c.id);
  if (!r) { console.log(c.name.padEnd(18), 'ingen data'); continue; }
  console.log(c.name.padEnd(18), String(r.matches).padStart(7), r.model.rps.toFixed(4).padStart(10), r.baseline.rps.toFixed(4).padStart(7), r.model.logLoss.toFixed(3).padStart(7), (r.model.accuracy * 100).toFixed(1).padStart(6), r.validated ? '  JA' : '  NEJ');
}
