import type { Lineup, StandingRow } from '@ufa/core';
import { router } from 'expo-router';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { font, radius, space, useTheme } from '@/lib/theme';
import { Crest } from './ui';

/** Tvåsidig jämförelsestapel (hemma vs borta), t.ex. bollinnehav, skott, xG. */
export function CompareBar({ label, home, away, format = (v) => String(v), higherIsBetter = true }: { label: string; home?: number; away?: number; format?: (v: number) => string; higherIsBetter?: boolean }) {
  const { c } = useTheme();
  if (home === undefined && away === undefined) return null;
  const h = home ?? 0, a = away ?? 0;
  const total = h + a || 1;
  const hLead = higherIsBetter ? h > a : h < a;
  const aLead = higherIsBetter ? a > h : a < h;
  return (
    <View style={{ gap: 6 }} accessible accessibilityLabel={`${label}: ${format(h)} mot ${format(a)}`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[font.small, { color: hLead ? c.text : c.textDim, fontWeight: hLead ? '800' : '600', minWidth: 48 }]}>{home === undefined ? '–' : format(h)}</Text>
        <Text style={[font.small, { color: c.textDim }]}>{label}</Text>
        <Text style={[font.small, { color: aLead ? c.text : c.textDim, fontWeight: aLead ? '800' : '600', minWidth: 48, textAlign: 'right' }]}>{away === undefined ? '–' : format(a)}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 4, height: 6 }}>
        <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: c.cardAlt, borderRadius: 3, overflow: 'hidden' }}>
          <View style={{ width: `${(h / total) * 100}%`, backgroundColor: hLead ? c.home : c.textFaint, borderRadius: 3 }} />
        </View>
        <View style={{ flex: 1, backgroundColor: c.cardAlt, borderRadius: 3, overflow: 'hidden' }}>
          <View style={{ width: `${(a / total) * 100}%`, backgroundColor: aLead ? c.away : c.textFaint, borderRadius: 3 }} />
        </View>
      </View>
    </View>
  );
}

export function ProbabilityBar({ home, draw, away, labels }: { home: number; draw: number; away: number; labels: [string, string, string] }) {
  const { c } = useTheme();
  const parts = [
    { v: home, color: c.home, l: labels[0] },
    { v: draw, color: c.draw, l: labels[1] },
    { v: away, color: c.away, l: labels[2] },
  ];
  return (
    <View style={{ gap: space(2) }}>
      <View style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 }}>
        {parts.map((p) => <View key={p.l} style={{ flex: Math.max(p.v, 0.001), backgroundColor: p.color }} />)}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {parts.map((p) => (
          <View key={p.l} style={{ alignItems: 'center', flex: 1 }}>
            <Text style={[font.h3, { color: p.color }]}>{Math.round(p.v * 100)}%</Text>
            <Text numberOfLines={1} style={[font.tiny, { color: c.textDim }]}>{p.l}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function FormPills({ form, size = 20 }: { form: Array<'W' | 'D' | 'L'>; size?: number }) {
  const { c } = useTheme();
  const map = { W: { bg: c.win, t: 'V' }, D: { bg: c.draw, t: 'O' }, L: { bg: c.loss, t: 'F' } };
  return (
    <View style={{ flexDirection: 'row', gap: 3 }} accessibilityLabel={`Form: ${form.join(' ')}`}>
      {form.map((r, i) => (
        <View key={i} style={{ width: size, height: size, borderRadius: 5, backgroundColor: map[r].bg, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#06110C', fontSize: size * 0.5, fontWeight: '800' }}>{map[r].t}</Text>
        </View>
      ))}
    </View>
  );
}

/** Tabell med zonmarkering (CL, Europa, kval, nedflyttning) enligt tävlingens regler. */
export function StandingsTable({ rows, highlight, compact, view = 'table' }: { rows: StandingRow[]; highlight?: string[]; compact?: boolean; view?: 'table' | 'form' }) {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  // Smala skärmar: dölj formkolumn och målkolumn så att lagnamnen får plats (form har egen vy).
  const wide = width >= 560;
  const showForm = view === 'form' || (!compact && wide);
  const mode: 'compact' | 'short' | 'full' | 'form' = view === 'form' ? 'form' : compact ? 'compact' : wide ? 'full' : 'short';
  const cols = { compact: ['S', 'MS', 'P'], short: ['S', 'V', 'O', 'F', 'MS', 'P'], full: ['S', 'V', 'O', 'F', 'Mål', 'MS', 'P'], form: ['P'] }[mode];
  const values = (r: StandingRow): Array<number | string> => ({
    compact: [r.played, r.goalDiff, r.points],
    short: [r.played, r.won, r.drawn, r.lost, r.goalDiff, r.points],
    full: [r.played, r.won, r.drawn, r.lost, `${r.goalsFor}-${r.goalsAgainst}`, r.goalDiff, r.points],
    form: [r.points],
  })[mode];
  const zones = [...new Map(rows.filter((r) => r.zone).map((r) => [r.zoneLabel ?? r.zone, r.zone!])).entries()];
  return (
    <View>
      <View style={{ flexDirection: 'row', paddingHorizontal: space(3), paddingVertical: space(2), backgroundColor: c.cardAlt }}>
        <Text style={[font.tiny, { color: c.textFaint, width: 26 }]}>#</Text>
        <Text style={[font.tiny, { color: c.textFaint, flex: 1 }]}>Lag</Text>
        {showForm && <Text style={[font.tiny, { color: c.textFaint, width: 90 }]}>Form</Text>}
        {cols.map((h) => <Text key={h} style={[font.tiny, { color: c.textFaint, width: h === 'Mål' ? 46 : 28, textAlign: 'center' }]}>{h}</Text>)}
      </View>
      {rows.map((r, i) => {
        const hl = highlight?.includes(r.team.id);
        const groupHeader = r.group && r.group !== rows[i - 1]?.group;
        return (
          <View key={`${r.group ?? ''}${r.team.id}`}>
          {groupHeader && <Text style={[font.tiny, { color: c.accent, paddingHorizontal: space(3), paddingTop: space(3), paddingBottom: space(1) }]}>{r.group!.toUpperCase()}</Text>}
          <Pressable onPress={() => router.push({ pathname: '/team/[id]', params: { id: r.team.id } })} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: space(2.5), paddingHorizontal: space(3), backgroundColor: hl ? c.accent + '1A' : pressed ? c.cardAlt : 'transparent' })}>
            <View style={{ width: 26, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={{ width: 3, height: 18, borderRadius: 2, backgroundColor: r.zone ? c.zone[r.zone] : 'transparent' }} />
              <Text style={[font.small, { color: c.text }]}>{r.rank}</Text>
            </View>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
              <Crest uri={r.team.logo} name={r.team.name} size={18} />
              <Text numberOfLines={1} style={[font.small, { color: c.text, flex: 1, fontWeight: hl ? '800' : '600' }]}>{r.team.shortName ?? r.team.name}</Text>
            </View>
            {showForm && <View style={{ width: 90 }}><FormPills form={r.form} size={15} /></View>}
            {values(r).map((v, i, arr) => (
              <Text key={i} style={[font.small, { color: i === arr.length - 1 ? c.text : c.textDim, width: typeof v === 'string' ? 46 : 28, textAlign: 'center', fontWeight: i === arr.length - 1 ? '800' : '500', fontVariant: ['tabular-nums'] }]}>
                {typeof v === 'number' && i === arr.length - 2 && v > 0 ? `+${v}` : v}
              </Text>
            ))}
          </Pressable>
          </View>
        );
      })}
      {zones.length > 0 && (
        <View style={{ padding: space(3), gap: space(1.5) }}>
          {zones.map(([label, zone]) => (
            <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
              <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: c.zone[zone] }} />
              <Text style={[font.tiny, { color: c.textDim, fontWeight: '500' }]}>{label}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/**
 * Plan med formation. Använder leverantörens rutnät ("rad:kolumn") när det finns; annars
 * placeras spelarna enligt formationssträngen. Visas aldrig om uppställning saknas.
 */
export function Pitch({ home, away, width = 340 }: { home: Lineup; away?: Lineup; width?: number }) {
  const { c, isDark } = useTheme();
  const h = width * 1.45;
  const grass = isDark ? '#0F2A1F' : '#E5F5EC';
  const lineCol = isDark ? '#2C5643' : '#B6DDC8';
  const place = (l: Lineup, top: boolean) => {
    const rows = new Map<number, Array<{ name: string; number?: number; col: number }>>();
    const formation = (l.formation ?? '').split('-').map(Number).filter((n) => n > 0);
    l.startXI.forEach((p, i) => {
      let r: number, col: number;
      if (p.grid && /^\d+:\d+$/.test(p.grid)) {
        [r, col] = p.grid.split(':').map(Number) as [number, number];
      } else {
        // Härled rad från formation: GK först, sedan formationens rader.
        if (i === 0) { r = 1; col = 1; } else {
          let idx = i - 1; r = 2;
          for (const n of formation) { if (idx < n) break; idx -= n; r++; }
          col = idx + 1;
        }
      }
      rows.set(r, [...(rows.get(r) ?? []), { name: p.player.name, number: p.number, col }]);
    });
    const maxRow = Math.max(...rows.keys(), 1);
    const out: Array<{ x: number; y: number; name: string; number?: number }> = [];
    for (const [r, ps] of rows) {
      ps.sort((a, b) => a.col - b.col);
      ps.forEach((p, i) => {
        const x = ((i + 1) / (ps.length + 1)) * width;
        const half = h / 2;
        const frac = (r - 1) / Math.max(maxRow - 1, 1);
        const y = top ? 24 + frac * (half - 56) : h - 24 - frac * (half - 56);
        out.push({ x: top ? x : width - x, y, name: p.name, number: p.number });
      });
    }
    return out;
  };
  const shortName = (n: string) => n.split(' ').slice(-1)[0]!.slice(0, 11);
  return (
    <Svg width={width} height={h} accessibilityLabel="Laguppställningar på planen">
      <Rect x={0} y={0} width={width} height={h} rx={14} fill={grass} />
      <Rect x={8} y={8} width={width - 16} height={h - 16} fill="none" stroke={lineCol} strokeWidth={1.5} />
      <Line x1={8} y1={h / 2} x2={width - 8} y2={h / 2} stroke={lineCol} strokeWidth={1.5} />
      <Circle cx={width / 2} cy={h / 2} r={width * 0.13} stroke={lineCol} strokeWidth={1.5} fill="none" />
      <Rect x={width * 0.22} y={8} width={width * 0.56} height={h * 0.13} fill="none" stroke={lineCol} strokeWidth={1.5} />
      <Rect x={width * 0.22} y={h - 8 - h * 0.13} width={width * 0.56} height={h * 0.13} fill="none" stroke={lineCol} strokeWidth={1.5} />
      {[{ l: home, top: true, col: c.home }, ...(away ? [{ l: away, top: false, col: c.away }] : [])].map(({ l, top, col }) => (
        <G key={l.teamId}>
          {place(l, top).map((p, i) => (
            <G key={i}>
              <Circle cx={p.x} cy={p.y} r={13} fill={col} />
              <SvgText x={p.x} y={p.y + 4} fontSize={11} fontWeight="800" fill="#06110C" textAnchor="middle">{p.number ?? ''}</SvgText>
              <SvgText x={p.x} y={p.y + 26} fontSize={10} fontWeight="600" fill={c.text} textAnchor="middle">{shortName(p.name)}</SvgText>
            </G>
          ))}
        </G>
      ))}
    </Svg>
  );
}

/** Radardiagram för spelarjämförelse (värden normaliserade 0..1 per axel). */
export function Radar({ axes, a, b, size = 280, colors }: { axes: string[]; a: number[]; b: number[]; size?: number; colors: [string, string] }) {
  const { c } = useTheme();
  const cx = size / 2, cy = size / 2, r = size / 2 - 42;
  const pt = (i: number, v: number) => {
    const ang = (Math.PI * 2 * i) / axes.length - Math.PI / 2;
    return [cx + Math.cos(ang) * r * v, cy + Math.sin(ang) * r * v] as const;
  };
  const poly = (vals: number[]) => vals.map((v, i) => pt(i, Math.max(0.04, v)).join(',')).join(' ');
  if (axes.length < 3) return null;
  return (
    <Svg width={size} height={size}>
      {[0.25, 0.5, 0.75, 1].map((lv) => <Polygon key={lv} points={axes.map((_, i) => pt(i, lv).join(',')).join(' ')} fill="none" stroke={c.border} strokeWidth={1} />)}
      {axes.map((ax, i) => {
        const [x, y] = pt(i, 1);
        const [lx, ly] = pt(i, 1.2);
        return (
          <G key={ax}>
            <Line x1={cx} y1={cy} x2={x} y2={y} stroke={c.border} />
            <SvgText x={lx} y={ly + 4} fontSize={10} fill={c.textDim} textAnchor="middle">{ax}</SvgText>
          </G>
        );
      })}
      <Polygon points={poly(a)} fill={colors[0] + '40'} stroke={colors[0]} strokeWidth={2} />
      <Polygon points={poly(b)} fill={colors[1] + '40'} stroke={colors[1]} strokeWidth={2} />
    </Svg>
  );
}

export function StatTile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 92, padding: space(3), borderRadius: radius.md, backgroundColor: c.cardAlt, gap: 2 }}>
      <Text style={[font.h2, { color: c.text, fontVariant: ['tabular-nums'] }]}>{value}</Text>
      <Text style={[font.tiny, { color: c.textDim }]}>{label}</Text>
      {sub && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{sub}</Text>}
    </View>
  );
}

export function LeaderList({ items, metric }: { items: Array<{ id: string; name: string; team?: string; teamLogo?: string; photo?: string; value: number; sub?: string }>; metric: string }) {
  const { c } = useTheme();
  return (
    <View>
      {items.map((p, i) => (
        <Pressable key={p.id} onPress={() => router.push({ pathname: '/player/[id]', params: { id: p.id } })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(2.5), paddingHorizontal: space(4) }}>
          <Text style={[font.small, { color: c.textFaint, width: 20 }]}>{i + 1}</Text>
          <Crest uri={p.teamLogo} name={p.team ?? p.name} size={20} />
          <View style={{ flex: 1 }}>
            <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{p.name}</Text>
            {p.team && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{p.team}{p.sub ? ` · ${p.sub}` : ''}</Text>}
          </View>
          <Text style={[font.h3, { color: c.text }]} accessibilityLabel={`${p.value} ${metric}`}>{p.value}</Text>
        </Pressable>
      ))}
    </View>
  );
}
