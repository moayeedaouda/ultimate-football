import type { Fixture } from './types';

/**
 * Exporterar matcher som iCalendar (RFC 5545) så att de kan prenumereras på i telefonens
 * kalender. Matcher utan känt klockslag blir heldagshändelser; resultat skrivs inte in i
 * titeln (ingen spoiler i kalendern).
 */
export function toICalendar(fixtures: Fixture[], opts: { name: string; source: string; now?: number; durationMin?: number }): string {
  const stamp = icsUtc(new Date(opts.now ?? Date.now()));
  const dur = (opts.durationMin ?? 115) * 60_000;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ultimate Football//Matchkalender//SV',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(opts.name)}`,
    'X-WR-TIMEZONE:Europe/Stockholm',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
  ];
  for (const f of fixtures) {
    if (f.status === 'cancelled') continue;
    const start = new Date(f.kickoff);
    const desc = [f.competition.name, f.round, f.status === 'postponed' ? 'Uppskjuten – ny tid ej fastställd i källan.' : undefined, `Källa: ${opts.source}`]
      .filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${esc(f.id)}@ultimate-football`,
      `DTSTAMP:${stamp}`,
      ...(f.timeKnown
        ? [`DTSTART:${icsUtc(start)}`, `DTEND:${icsUtc(new Date(start.getTime() + dur))}`]
        : [`DTSTART;VALUE=DATE:${icsDate(start)}`, `DTEND;VALUE=DATE:${icsDate(new Date(start.getTime() + 86_400_000))}`]),
      `SUMMARY:${esc(`${f.home.name} – ${f.away.name}`)}`,
      ...(f.venue ? [`LOCATION:${esc(f.venue)}`] : []),
      `DESCRIPTION:${esc(desc)}`,
      ...(f.status === 'postponed' ? ['STATUS:TENTATIVE'] : ['STATUS:CONFIRMED']),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

function icsUtc(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}
function icsDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}
function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Radbrytning efter 75 oktetter (UTF-8), utan att dela flerbytestecken. */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let limit = 75;
  for (const ch of line) {
    if (enc.encode(cur + ch).length > limit) {
      out.push(cur);
      cur = '';
      limit = 74; // fortsättningsrader börjar med ett mellanslag
    }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}
