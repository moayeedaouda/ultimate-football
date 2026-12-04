import { type Bracket, type BracketMatch, compactTeamNames, type FixtureDifficulty, type PositionHistory, type SeasonSimulation, type Streak } from '@ufa/core';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Polyline, Text as SvgText } from 'react-native-svg';
import { api, calendarUrl, EMBEDDED, type VoteChoice, type VoteResult, useVotes } from '@/lib/api';
import { useSpoiler } from '@/lib/spoiler';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';
import { Card, Crest, Pill } from './ui';


/**
 * Kategoriska seriefärger (validerade för färgblindhet mot kortets yta i ljust och mörkt läge).
 * Tilldelas i fast ordning och följer laget – inte placeringen.
 */
const SERIES = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05'],
};

const openMatch = (id: string) => router.push({ pathname: '/match/[id]', params: { id } });

// ---------------------------------------------------------------------------
// Sviter
// ---------------------------------------------------------------------------

export function StreakList({ streaks, max = 4, emptyText }: { streaks: Streak[]; max?: number; emptyText?: string }) {
  const { c } = useTheme();
  if (streaks.length === 0) return emptyText ? <Text style={[font.small, { color: c.textFaint }]}>{emptyText}</Text> : null;
  return (
    <View style={{ gap: space(1.5) }}>
      {streaks.slice(0, max).map((s) => {
        const icon = s.sentiment === 'positive' ? 'trending-up' : s.sentiment === 'negative' ? 'trending-down' : 'stats-chart';
        const col = s.sentiment === 'positive' ? c.win : s.sentiment === 'negative' ? c.loss : c.textDim;
        return (
          <View key={`${s.kind}-${s.venue}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }} accessible accessibilityLabel={s.label}>
            <Ionicons name={icon} size={16} color={col} />
            <Text style={[font.small, { color: c.text, flex: 1 }]}>{s.label}</Text>
          </View>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Tabellkurva
// ---------------------------------------------------------------------------

/**
 * Placering omgång för omgång för upp till fyra valda lag. Tryck i diagrammet för att se
 * placeringen i en viss omgång (hårkors). Lagnamnen står vid linjernas slut, så att
 * identiteten aldrig bara bärs av färgen.
 */
export function PositionChart({ history, initial }: { history: PositionHistory; initial: string[] }) {
  const { c, isDark } = useTheme();
  const [width, setWidth] = useState(0);
  const palette = isDark ? SERIES.dark : SERIES.light;
  // Varje valt lag får en fast färgplats som behålls när andra lag väljs bort.
  const [slots, setSlots] = useState<Array<string | null>>(() => {
    const s: Array<string | null> = [null, null, null, null];
    initial.slice(0, 4).forEach((id, i) => { s[i] = id; });
    return s;
  });
  const [hover, setHover] = useState<number | null>(null);
  const n = history.teams.length;
  const steps = history.steps.length;
  const sorted = useMemo(() => [...history.teams].sort((a, b) => (a.ranks.at(-1) ?? 99) - (b.ranks.at(-1) ?? 99)), [history]);
  const names = useMemo(() => compactTeamNames(history.teams.map((t) => t.team.name)), [history]);
  const label = (t: { name: string }) => names.get(t.name) ?? t.name;

  const toggle = (id: string) => {
    setSlots((s) => {
      const i = s.indexOf(id);
      if (i >= 0) { const copy = [...s]; copy[i] = null; return copy; }
      const free = s.indexOf(null);
      if (free < 0) return s; // max fyra lag
      const copy = [...s]; copy[free] = id; return copy;
    });
  };

  const padL = 28, padR = 92, padT = 10, padB = 24;
  const h = Math.max(220, Math.min(360, n * 16));
  const plotW = Math.max(100, width - padL - padR), plotH = h - padT - padB;
  const x = (i: number) => padL + (steps <= 1 ? plotW / 2 : (i / (steps - 1)) * plotW);
  const y = (rank: number) => padT + ((rank - 1) / Math.max(1, n - 1)) * plotH;
  const selected = slots.map((id, slot) => (id ? { slot, team: history.teams.find((t) => t.team.id === id)! } : null)).filter((v): v is { slot: number; team: PositionHistory['teams'][number] } => !!v && !!v.team);

  const onTouch = (lx: number) => {
    const i = Math.round(((lx - padL) / plotW) * (steps - 1));
    setHover(Math.max(0, Math.min(steps - 1, i)));
  };

  const yTicks = [1, Math.ceil(n / 4), Math.ceil(n / 2), Math.ceil((3 * n) / 4), n].filter((v, i, a) => a.indexOf(v) === i);
  const xTicks = steps <= 6 ? history.steps.map((_, i) => i) : [0, Math.floor((steps - 1) / 2), steps - 1];

  return (
    <View style={{ gap: space(2) }} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      {width > 0 && <View
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => onTouch(e.nativeEvent.locationX)}
        onResponderMove={(e) => onTouch(e.nativeEvent.locationX)}
        // @ts-expect-error – hover finns bara på webben
        onMouseMove={Platform.OS === 'web' ? (e: { nativeEvent: { offsetX: number } }) => onTouch(e.nativeEvent.offsetX) : undefined}
        onMouseLeave={Platform.OS === 'web' ? () => setHover(null) : undefined}
        accessibilityLabel={`Tabellplacering per omgång för ${selected.map((s) => `${s.team.team.name} (nu ${s.team.ranks.at(-1) ?? '–'}:a)`).join(', ')}`}
      >
        <Svg width={width} height={h}>
          {yTicks.map((r) => (
            <G key={r}>
              <Line x1={padL} x2={padL + plotW} y1={y(r)} y2={y(r)} stroke={c.border} strokeWidth={1} />
              <SvgText fontFamily={SVG_FONT} x={padL - 6} y={y(r) + 4} fontSize={10} fill={c.textFaint} textAnchor="end">{r}</SvgText>
            </G>
          ))}
          {xTicks.map((i) => (
            <SvgText fontFamily={SVG_FONT} key={i} x={x(i)} y={h - 6} fontSize={10} fill={c.textFaint} textAnchor={i === 0 ? 'start' : i === steps - 1 ? 'end' : 'middle'}>{history.steps[i]!.label}</SvgText>
          ))}
          {hover !== null && <Line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} stroke={c.textFaint} strokeWidth={1} strokeDasharray="3,3" />}
          {selected.map(({ slot, team }) => {
            const pts = team.ranks.map((r, i) => (r === null ? null : `${x(i)},${y(r)}`)).filter(Boolean).join(' ');
            const lastIdx = team.ranks.length - 1 - [...team.ranks].reverse().findIndex((r) => r !== null);
            const last = team.ranks[lastIdx];
            return (
              <G key={team.team.id}>
                <Polyline points={pts} fill="none" stroke={palette[slot]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {last != null && <Circle cx={x(lastIdx)} cy={y(last)} r={4} fill={palette[slot]} stroke={c.card} strokeWidth={2} />}
                {hover !== null && team.ranks[hover] != null && <Circle cx={x(hover)} cy={y(team.ranks[hover]!)} r={4} fill={palette[slot]} stroke={c.card} strokeWidth={2} />}
              </G>
            );
          })}
          {/* Direktetiketter vid linjeslut, utan överlapp. */}
          {labelPositions(selected.map(({ slot, team }) => ({ slot, team, y: y(team.ranks.filter((r) => r !== null).at(-1) ?? n) })), padT, padT + plotH).map(({ slot, team, y: ly }) => (
            <SvgText fontFamily={SVG_FONT} key={team.team.id} x={padL + plotW + 8} y={ly + 4} fontSize={11} fontWeight="700" fill={c.text}>
              {`${team.ranks.filter((r) => r !== null).at(-1) ?? '–'}. ${label(team.team)}`}
            </SvgText>
          ))}
        </Svg>
        {hover !== null && (
          <View pointerEvents="none" style={{ position: 'absolute', top: 4, left: Math.min(Math.max(0, x(hover) - 70), width - 150), width: 150, backgroundColor: c.cardAlt, borderRadius: radius.sm, padding: space(2), gap: 2, borderWidth: 1, borderColor: c.border }}>
            <Text style={[font.tiny, { color: c.textDim }]}>{history.steps[hover]!.label}</Text>
            {selected.map(({ slot, team }) => (
              <View key={team.team.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette[slot] }} />
                <Text style={[font.small, { color: c.text, flex: 1 }]} numberOfLines={1}>{label(team.team)}</Text>
                <Text style={[font.small, { color: c.text, fontVariant: ['tabular-nums'] }]}>{team.ranks[hover] ?? '–'}:a · {team.points[hover] ?? 0} p</Text>
              </View>
            ))}
          </View>
        )}
      </View>}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Välj upp till fyra lag:</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(1.5) }}>
        {sorted.map((t) => {
          const slot = slots.indexOf(t.team.id);
          return (
            <Pressable key={t.team.id} onPress={() => toggle(t.team.id)} accessibilityRole="checkbox" accessibilityState={{ checked: slot >= 0 }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space(2.5), paddingVertical: space(1.5), borderRadius: radius.pill, borderWidth: 1, borderColor: slot >= 0 ? palette[slot] : c.border, backgroundColor: slot >= 0 ? c.cardAlt : 'transparent' }}>
              {slot >= 0 && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette[slot] }} />}
              <Text style={[font.small, { color: slot >= 0 ? c.text : c.textDim }]}>{label(t.team)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** SVG-text ärver inte appens typsnitt på webben. */
const SVG_FONT = Platform.OS === 'web' ? 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' : undefined;

function labelPositions<T extends { y: number }>(items: T[], top: number, bottom: number, gap = 14): T[] {
  const s = [...items].sort((a, b) => a.y - b.y).map((it) => ({ ...it }));
  for (let i = 1; i < s.length; i++) if (s[i]!.y - s[i - 1]!.y < gap) s[i]!.y = s[i - 1]!.y + gap;
  const overflow = (s.at(-1)?.y ?? 0) - bottom;
  if (overflow > 0) for (const it of s) it.y = Math.max(top, it.y - overflow);
  return s;
}

// ---------------------------------------------------------------------------
// Säsongssimulering
// ---------------------------------------------------------------------------

const pct = (v: number) => (v >= 0.995 ? '>99 %' : v > 0 && v < 0.005 ? '<1 %' : `${Math.round(v * 100)} %`);

export function SimulationTable({ sim, highlight = [] }: { sim: SeasonSimulation; highlight?: string[] }) {
  const { c } = useTheme();
  const names = useMemo(() => compactTeamNames(sim.teams.map((t) => t.team.name)), [sim]);
  const zones = sim.zones.filter((z) => z.from > 1 || z.to > 1).slice(0, 3);
  const cols = [{ key: 'title', label: 'Guld' }, ...zones.map((z) => ({ key: z.label, label: z.label.replace('Champions League', 'CL').replace('Europa League', 'EL').replace('Conference League', 'ECL').replace('Nedflyttning', 'Ned.') }))];
  const cell = (v: number) => (
    <View style={{ width: 52, alignItems: 'flex-end' }}>
      <Text style={[font.small, { color: v < 0.005 ? c.textFaint : c.text, fontVariant: ['tabular-nums'] }]}>{v === 0 ? '–' : pct(v)}</Text>
      <View style={{ height: 3, width: 40, backgroundColor: c.cardAlt, borderRadius: 2, marginTop: 2 }}>
        <View style={{ height: 3, width: Math.max(0, Math.min(40, v * 40)), backgroundColor: c.accent, borderRadius: 2 }} />
      </View>
    </View>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
      <View style={{ minWidth: '100%' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space(2), borderBottomWidth: 1, borderColor: c.border }}>
          <Text style={[font.tiny, { color: c.textDim, flex: 1, minWidth: 130 }]}>LAG</Text>
          <Text style={[font.tiny, { color: c.textDim, width: 44, textAlign: 'right' }]}>P NU</Text>
          <Text style={[font.tiny, { color: c.textDim, width: 52, textAlign: 'right' }]}>xP SLUT</Text>
          {cols.map((col) => <Text key={col.key} style={[font.tiny, { color: c.textDim, width: 52, textAlign: 'right' }]}>{col.label.toUpperCase()}</Text>)}
        </View>
        {sim.teams.map((t) => (
          <Pressable key={t.team.id} onPress={() => router.push({ pathname: '/team/[id]', params: { id: t.team.id } })}
            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space(2), borderBottomWidth: 1, borderColor: c.border, backgroundColor: highlight.includes(t.team.id) ? c.cardAlt : 'transparent' }}
            accessibilityLabel={`${t.team.name}: ${t.currentPoints} poäng nu, väntat ${t.expectedPoints.toFixed(0)}, guld ${pct(t.title)}`}>
            <View style={{ flex: 1, minWidth: 130, flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
              <Crest uri={t.team.logo} name={t.team.name} size={18} />
              <Text style={[font.small, { color: c.text, flexShrink: 1 }]} numberOfLines={1}>{names.get(t.team.name) ?? t.team.name}</Text>
            </View>
            <Text style={[font.small, { color: c.textDim, width: 44, textAlign: 'right', fontVariant: ['tabular-nums'] }]}>{t.currentPoints}</Text>
            <Text style={[font.small, { color: c.text, width: 52, textAlign: 'right', fontWeight: '700', fontVariant: ['tabular-nums'] }]}>{t.expectedPoints.toFixed(0)}</Text>
            {cell(t.title)}
            {zones.map((z) => <View key={z.label}>{cell(t.zones[z.label] ?? 0)}</View>)}
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Schemats svårighetsgrad
// ---------------------------------------------------------------------------

export function DifficultyStrip({ items }: { items: FixtureDifficulty[] }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space(1) }}>
      {items.map((d) => (
        <Pressable key={d.fixture.id} onPress={() => openMatch(d.fixture.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(1.5) }}
          accessibilityLabel={`${d.home ? 'Hemma' : 'Borta'} mot ${d.opponent.name}, svårighet ${d.difficulty} av 5. ${d.reason}`}>
          <View style={{ flexDirection: 'row', gap: 3 }} accessibilityElementsHidden>
            {[1, 2, 3, 4, 5].map((i) => <View key={i} style={{ width: 6, height: 16, borderRadius: 2, backgroundColor: i <= d.difficulty ? c.accent : c.cardAlt }} />)}
          </View>
          <Text style={[font.small, { color: c.text, width: 16, fontVariant: ['tabular-nums'], fontWeight: '800' }]}>{d.difficulty}</Text>
          <Crest uri={d.opponent.logo} name={d.opponent.name} size={18} />
          <View style={{ flex: 1 }}>
            <Text style={[font.body, { color: c.text }]} numberOfLines={1}>{d.opponent.shortName ?? d.opponent.name}</Text>
            <Text style={[font.tiny, { color: c.textDim, fontWeight: '500' }]}>{d.home ? 'Hemma' : 'Borta'} · {new Date(d.fixture.kickoff).toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Stockholm' }).replace(/\.$/, '')} · {d.fixture.competition.name}</Text>
          </View>
        </Pressable>
      ))}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Svårighet 1 = lättast, 5 = svårast. {items[0]?.winProbability !== undefined ? 'Bygger på den validerade prognosmodellen (lagets förväntade poäng i matchen).' : 'Bygger på motståndarens tabellplacering (+1 på bortaplan).'}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Utslagsträd
// ---------------------------------------------------------------------------

function BracketCard({ m }: { m: BracketMatch }) {
  const { c } = useTheme();
  const { hidden: hide, reveal } = useSpoiler(m.fixture);
  const row = (side: 'home' | 'away') => {
    const t = m.fixture[side];
    const won = !hide && m.winnerId === t.id;
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1.5) }}>
        <Crest uri={t.logo} name={t.name} size={16} />
        <Text style={[font.small, { color: won || !m.winnerId || hide ? c.text : c.textFaint, fontWeight: won ? '800' : '500', flex: 1 }]} numberOfLines={1}>{t.name}</Text>
        <Text style={[font.small, { color: c.text, fontWeight: won ? '800' : '500', fontVariant: ['tabular-nums'] }]}>
          {hide ? '•' : m.fixture.score[side] ?? ''}
          {!hide && m.fixture.penalties ? ` (${m.fixture.penalties[side]})` : ''}
        </Text>
      </View>
    );
  };
  return (
    <Pressable onPress={() => (hide ? reveal() : openMatch(m.fixture.id))} onLongPress={() => openMatch(m.fixture.id)}
      style={{ width: 190, padding: space(2.5), gap: space(1), borderRadius: radius.md, backgroundColor: c.card, borderWidth: 1, borderColor: c.border }}
      accessibilityLabel={hide ? `${m.fixture.home.name} mot ${m.fixture.away.name}, resultat dolt. Tryck för att visa.` : `${m.fixture.home.name} ${m.fixture.score.home ?? ''} – ${m.fixture.score.away ?? ''} ${m.fixture.away.name}`}>
      {row('home')}
      {row('away')}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>
        {new Date(m.fixture.kickoff).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' })}
        {!hide && m.fixture.status === 'finished-pen' ? ' · straffar' : !hide && m.fixture.status === 'finished-aet' ? ' · efter förl.' : ''}
        {hide ? ' · tryck för resultat' : ''}
      </Text>
    </Pressable>
  );
}

/**
 * Utslagsträd: en kolumn per omgång. Korten i varje kolumn fördelas jämnt så att två matcher
 * står bredvid den match deras vinnare möts i.
 */
export function BracketView({ bracket }: { bracket: Bracket }) {
  const { c } = useTheme();
  const first = bracket.rounds[0]?.matches.length ?? 1;
  const cardH = 84, gap = space(2);
  const height = first * (cardH + gap);
  const final = bracket.rounds.at(-1)?.label === 'Final' ? bracket.rounds.at(-1)!.matches[0] : undefined;
  const { hidden: finalHidden } = useSpoiler(final?.fixture);
  const champion = final?.winnerId ? (final.fixture.home.id === final.winnerId ? final.fixture.home : final.fixture.away) : undefined;
  return (
    <View style={{ gap: space(3) }}>
      {champion && !finalHidden && (
        <Card style={{ padding: space(4), flexDirection: 'row', alignItems: 'center', gap: space(3) }} onPress={() => openMatch(final!.fixture.id)}>
          <Ionicons name="trophy" size={22} color={c.warning} />
          <Crest uri={champion.logo} name={champion.name} size={28} />
          <View style={{ flex: 1 }}>
            <Text style={[font.h3, { color: c.text }]}>{champion.name} vann</Text>
            <Text style={[font.small, { color: c.textDim }]}>Final: {final!.fixture.home.name} {final!.fixture.score.home}–{final!.fixture.score.away} {final!.fixture.away.name}{final!.fixture.penalties ? ` (straffar ${final!.fixture.penalties.home}–${final!.fixture.penalties.away})` : ''}</Text>
          </View>
        </Card>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ gap: space(3), paddingBottom: space(2) }}>
        {bracket.rounds.map((r) => (
          <View key={r.label} style={{ gap: space(2) }}>
            <Text style={[font.tiny, { color: c.textDim }]}>{r.label.toUpperCase()}</Text>
            <View style={{ height: bracket.linked ? height : undefined, justifyContent: 'space-around', gap: bracket.linked ? 0 : gap }}>
              {r.matches.map((m) => <BracketCard key={m.fixture.id} m={m} />)}
            </View>
          </View>
        ))}
        {bracket.thirdPlace && (
          <View style={{ gap: space(2) }}>
            <Text style={[font.tiny, { color: c.textDim }]}>BRONSMATCH</Text>
            <View style={{ height: bracket.linked ? height : undefined, justifyContent: 'center' }}><BracketCard m={bracket.thirdPlace} /></View>
          </View>
        )}
      </ScrollView>
      {!bracket.linked && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Alla lag i senare omgångar är inte kända ännu – matcherna visas i speldagsordning.</Text>}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Fansens röster
// ---------------------------------------------------------------------------

export function VoteCard({ fixtureId, homeName, awayName }: { fixtureId: string; homeName: string; awayName: string }) {
  const { c } = useTheme();
  const deviceId = usePrefs((s) => s.deviceId);
  const q = useVotes(fixtureId, deviceId);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const v = q.data && !('unavailable' in q.data) ? (q.data as VoteResult) : null;
  if (!v) return null;
  const vote = async (choice: VoteChoice) => {
    setBusy(true); setError(null);
    try {
      const r = await api.vote(fixtureId, deviceId, choice);
      qc.setQueryData(['votes', fixtureId], r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const options: Array<{ k: VoteChoice; label: string }> = [{ k: 'home', label: homeName }, { k: 'draw', label: 'Oavgjort' }, { k: 'away', label: awayName }];
  const showResult = !!v.mine || !v.open;
  return (
    <Card style={{ padding: space(4), gap: space(3) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
        <Ionicons name="people" size={18} color={c.accent} />
        <Text style={[font.h3, { color: c.text, flex: 1 }]}>Vem vinner? Fansens röster</Text>
      </View>
      {options.map((o) => {
        const share = v.shares?.[o.k] ?? null;
        const mine = v.mine === o.k;
        return (
          <Pressable key={o.k} disabled={!v.open || busy} onPress={() => void vote(o.k)} accessibilityRole="radio" accessibilityState={{ checked: mine, disabled: !v.open }}
            style={{ borderRadius: radius.md, borderWidth: mine ? 2 : 1, borderColor: mine ? c.accent : c.border, overflow: 'hidden' }}>
            {showResult && share !== null && <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.round(share * 100)}%`, backgroundColor: c.cardAlt }} />}
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: space(3), gap: space(2) }}>
              <Text style={[font.body, { color: c.text, flex: 1, fontWeight: mine ? '700' : '500' }]} numberOfLines={1}>{o.label}</Text>
              {mine && <Ionicons name="checkmark-circle" size={18} color={c.accent} />}
              {showResult && <Text style={[font.small, { color: c.text, fontVariant: ['tabular-nums'] }]}>{share === null ? v.counts[o.k] : `${Math.round(share * 100)} %`}</Text>}
            </View>
          </Pressable>
        );
      })}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>
        {v.open ? (v.mine ? 'Du kan ändra din röst fram till avspark. ' : 'Rösta för att se vad andra tror. ') : 'Omröstningen stängde vid avspark. '}
        {v.total} {v.total === 1 ? 'röst' : 'röster'}{v.shares === null && v.total > 0 ? ' – andelar visas från 10 röster' : ''}. {v.note}
      </Text>
      {error && <Text style={[font.small, { color: c.loss }]}>{error}</Text>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Kalender
// ---------------------------------------------------------------------------

export function CalendarButton({ path, label = 'Lägg till i kalendern' }: { path: string; label?: string }) {
  // Kalenderprenumeration kräver en server med en adress som kalenderappen kan hämta från.
  if (EMBEDDED) return null;
  const open = () => {
    const url = calendarUrl(path, Platform.OS !== 'web');
    if (Platform.OS === 'web') window.open(url, '_blank');
    else void Linking.openURL(url);
  };
  return <Pill label={label} icon="calendar-outline" onPress={open} />;
}

/** "Gäller t.o.m. 20 sep · 8 matcher saknar resultat i källan" – så att data inte ser färskare ut än den är. */
export function CoverageNote({ asOf, missingResults }: { asOf: string | null; missingResults: number }) {
  const { c } = useTheme();
  if (!asOf && !missingResults) return null;
  const date = asOf ? new Date(asOf).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long', timeZone: 'Europe/Stockholm' }) : null;
  return (
    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
      {missingResults > 0 && <Ionicons name="alert-circle-outline" size={14} color={c.warning} style={{ marginTop: 1 }} />}
      <Text style={[font.tiny, { color: missingResults ? c.warning : c.textFaint, fontWeight: '500', flex: 1 }]}>
        {date ? `Senaste kända resultat: ${date}.` : ''}
        {missingResults > 0 ? ` ${missingResults} spelade ${missingResults === 1 ? 'match saknar' : 'matcher saknar'} resultat i källan och räknas inte.` : ''}
      </Text>
    </View>
  );
}
