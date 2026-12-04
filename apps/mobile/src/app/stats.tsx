import { COMPETITIONS, competitionById, seasonsBack } from '@ufa/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CompareBar } from '@/components/charts';
import { Field } from '@/components/feature';
import { Card, Divider, Loading, Pill, Screen, SectionHeader, Tabs, UnavailableNote } from '@/components/ui';
import { api, type CompetitionComparison, dataOf, type TeamSplits, unavailable, useSearch } from '@/lib/api';
import { STAT_LABEL } from '@/lib/format';
import { useDebounced } from '@/lib/hooks';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';

type Mode = 'teams' | 'leagues' | 'seasons';
type Pick = { id: string; name: string };

function TeamPick({ label, value, onPick, color }: { label: string; value?: Pick; onPick: (p?: Pick) => void; color: string }) {
  const { c } = useTheme();
  const [text, setText] = useState('');
  const q = useDebounced(text);
  const s = useSearch(q);
  const res = (s.data?.results ?? []).filter((r) => r.kind === 'team').slice(0, 5);
  return (
    <View style={{ flex: 1, gap: space(2) }}>
      <Text style={[font.tiny, { color }]}>{label}</Text>
      {value ? (
        <Pressable onPress={() => onPick(undefined)} style={{ padding: space(3), borderRadius: radius.md, borderWidth: 2, borderColor: color, backgroundColor: c.card }}>
          <Text style={{ color: c.text, fontWeight: '700' }}>{value.name}</Text>
          <Text style={[font.tiny, { color: c.textFaint }]}>Tryck för att byta</Text>
        </Pressable>
      ) : (
        <>
          <Field value={text} onChange={setText} placeholder="Sök lag" />
          {res.map((r) => <Pressable key={r.id} onPress={() => { onPick({ id: r.id, name: r.title }); setText(''); }} style={{ padding: space(2) }}><Text style={{ color: c.text }}>{r.title}</Text></Pressable>)}
        </>
      )}
    </View>
  );
}

function SplitTable({ a, b, names }: { a: TeamSplits; b: TeamSplits; names: [string, string] }) {
  const { c } = useTheme();
  const rows: Array<[string, 'total' | 'home' | 'away' | 'last5' | 'last10']> = [['Totalt', 'total'], ['Hemma', 'home'], ['Borta', 'away'], ['Senaste 5', 'last5'], ['Senaste 10', 'last10']];
  return (
    <Card style={{ padding: space(4), gap: space(4) }}>
      {rows.map(([label, k]) => {
        const x = a[k], y = b[k];
        return (
          <View key={k} style={{ gap: space(2) }}>
            <Text style={[font.tiny, { color: c.textFaint }]}>{label.toUpperCase()} ({x.played} resp. {y.played} matcher)</Text>
            <CompareBar label="Poäng per match" home={x.ppg ?? undefined} away={y.ppg ?? undefined} format={(v) => v.toFixed(2)} />
            <CompareBar label="Gjorda mål" home={x.goalsFor} away={y.goalsFor} />
            <CompareBar label="Insläppta mål" home={x.goalsAgainst} away={y.goalsAgainst} higherIsBetter={false} />
          </View>
        );
      })}
      {a.halves && b.halves && (
        <View style={{ gap: space(2) }}>
          <Text style={[font.tiny, { color: c.textFaint }]}>HALVLEKAR (matcher med halvtidsresultat)</Text>
          <CompareBar label="Mål 1:a halvlek" home={a.halves.firstHalf.for} away={b.halves.firstHalf.for} />
          <CompareBar label="Mål 2:a halvlek" home={a.halves.secondHalf.for} away={b.halves.secondHalf.for} />
          <CompareBar label="Insläppt 2:a halvlek" home={a.halves.secondHalf.against} away={b.halves.secondHalf.against} higherIsBetter={false} />
        </View>
      )}
      <Text style={[font.tiny, { color: c.textFaint }]}>{names[0]} till vänster, {names[1]} till höger.</Text>
    </Card>
  );
}

function CompTable({ d }: { d: CompetitionComparison }) {
  const { c } = useTheme();
  const fmt = (k: string, v: number | null) => (v === null ? '–' : k === 'goalsPerMatch' ? v.toFixed(2) : `${v}%`);
  return (
    <Card>
      <View style={{ flexDirection: 'row', padding: space(3) }}>
        <View style={{ flex: 1.4 }} />
        {d.columns.map((col) => <Text key={col.label} style={[font.tiny, { flex: 1, color: c.text, textAlign: 'right' }]} numberOfLines={2}>{col.label}{'\n'}<Text style={{ color: c.textFaint }}>{col.matches} m</Text></Text>)}
      </View>
      {d.rows.map((r) => {
        const vals = r.values.filter((v): v is number => v !== null);
        const max = vals.length ? Math.max(...vals) : null;
        return (
          <View key={r.label}><Divider />
            <View style={{ flexDirection: 'row', padding: space(3) }}>
              <Text style={[font.small, { flex: 1.4, color: c.textDim }]}>{r.label}</Text>
              {r.values.map((v, i) => <Text key={i} style={[font.small, { flex: 1, textAlign: 'right', color: v !== null && v === max && vals.length > 1 ? c.accent : c.text, fontWeight: '700' }]}>{fmt(String(r.key), v)}</Text>)}
            </View>
          </View>
        );
      })}
      <Divider />
      {d.halves.map((h) => <Text key={h.label} style={[font.tiny, { color: c.textFaint, fontWeight: '500', paddingHorizontal: space(3), paddingTop: space(2) }]}>{h.label}: {h.matchesWithHalftime ? `${h.firstHalfGoals} mål i 1:a, ${h.secondHalfGoals} i 2:a halvlek (${h.matchesWithHalftime} matcher med halvtidsresultat)` : 'halvtidsresultat saknas i källan'}</Text>)}
      <View style={{ height: space(3) }} />
    </Card>
  );
}

/** Statistikverktyg: lag mot lag, liga mot liga, säsong mot säsong – ur samma källa, med underlag synligt. */
export default function Stats() {
  const { c } = useTheme();
  const followedComps = usePrefs((s) => s.competitions);
  const [mode, setMode] = useState<Mode>('teams');
  const [a, setA] = useState<Pick>();
  const [b, setB] = useState<Pick>();
  const leagues = COMPETITIONS.filter((x) => x.type === 'league' && x.ids.openfootball).sort((x, y) => y.popularity - x.popularity);
  const [season, setSeason] = useState<string | undefined>();
  const [picked, setPicked] = useState<string[]>(['premier-league', 'la-liga', 'bundesliga']);
  const [comp, setComp] = useState(followedComps.find((x) => competitionById(x.id)?.type === 'league')?.id ?? 'premier-league');
  const def = competitionById(comp);
  const seasons = useMemo(() => (def ? seasonsBack(def, new Date(), 4) : []), [def]);
  const teamSeasons = useMemo(() => seasonsBack(competitionById('premier-league')!, new Date(), 3), []);

  const teams = useQuery({ queryKey: ['cmpTeams', a?.id, b?.id, season], queryFn: () => api.compareTeams(a!.id, b!.id, season), enabled: mode === 'teams' && !!a && !!b });
  const comps = useQuery({ queryKey: ['cmpComps', picked, season], queryFn: () => api.compareCompetitions(picked, season), enabled: mode === 'leagues' && picked.length > 0 });
  const seas = useQuery({ queryKey: ['cmpSeasons', comp, seasons], queryFn: () => api.compareSeasons(comp, seasons), enabled: mode === 'seasons' && seasons.length > 0 });

  return (
    <Screen>
      <Tabs<Mode> tabs={[{ id: 'teams', label: 'Lag mot lag' }, { id: 'leagues', label: 'Liga mot liga' }, { id: 'seasons', label: 'Säsong mot säsong' }]} value={mode} onChange={setMode} />
      {mode === 'teams' && (
        <>
          <View style={{ flexDirection: 'row', gap: space(3) }}>
            <TeamPick label="LAG A" value={a} onPick={setA} color={c.home} />
            <TeamPick label="LAG B" value={b} onPick={setB} color={c.away} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
            <Pill label="Aktuell säsong" active={!season} onPress={() => setSeason(undefined)} />
            {teamSeasons.slice(1).map((s) => <Pill key={s} label={s} active={season === s} onPress={() => setSeason(s)} />)}
          </View>
          {teams.isFetching && !teams.data ? <Loading /> : teams.data && (unavailable(teams.data) ? <UnavailableNote info={teams.data} /> : (() => {
            const d = dataOf(teams.data)!;
            return (
              <>
                {d.a.total.played + d.b.total.played === 0 && <UnavailableNote compact info="Inga spelade matcher i underlaget för vald säsong." />}
                <SplitTable a={d.a} b={d.b} names={[a!.name, b!.name]} />
                <Card style={{ padding: space(4), gap: space(2) }}>
                  <SectionHeader title="Form Index" icon="pulse" />
                  {([['a', a!.name, c.home], ['b', b!.name, c.away]] as const).map(([k, n, col]) => (
                    <View key={k} style={{ gap: 2 }}>
                      <Text style={{ color: col, fontWeight: '700' }}>{n}: {d.formIndex[k].index ?? '–'} <Text style={[font.tiny, { color: c.textFaint }]}>({d.formIndex[k].basis}, {d.formIndex[k].matches} matcher)</Text></Text>
                      {d.formIndex[k].components.map((x) => <Text key={x.label} style={[font.tiny, { color: c.textDim, fontWeight: '500' }]}>{x.label}: {x.value} (vikt {Math.round(x.weight * 100)}%)</Text>)}
                    </View>
                  ))}
                  <Text style={[font.tiny, { color: c.textFaint }]}>{d.formIndex.a.note}</Text>
                </Card>
                {(d.advanced.a || d.advanced.b) ? (
                  <Card style={{ padding: space(4), gap: space(3) }}>
                    <SectionHeader title="Snitt per match (matchstatistik)" />
                    {(['shots', 'shotsOnTarget', 'possession', 'xg', 'corners', 'passAccuracy'] as const).map((k) => <CompareBar key={k} label={STAT_LABEL[k] ?? k} home={d.advanced.a?.[k] ?? undefined} away={d.advanced.b?.[k] ?? undefined} />)}
                  </Card>
                ) : <UnavailableNote compact info="Avancerad statistik (skott, xG, bollinnehav) kräver matchstatistik från en licensierad källa." />}
              </>
            );
          })())}
        </>
      )}
      {mode === 'leagues' && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
            {leagues.slice(0, 18).map((l) => <Pill key={l.id} label={l.name} active={picked.includes(l.id)} onPress={() => setPicked((x) => (x.includes(l.id) ? x.filter((y) => y !== l.id) : [...x, l.id].slice(-5)))} />)}
          </View>
          {comps.isFetching && !comps.data ? <Loading /> : comps.data && (
            <>
              {comps.data.data.columns.length > 0 && <CompTable d={comps.data.data} />}
              {comps.data.data.ranking.length > 0 && <Text style={{ color: c.textDim }}>Flest mål per match: {comps.data.data.ranking[0]!.label} ({comps.data.data.ranking[0]!.goalsPerMatch})</Text>}
              {comps.data.missing.map((m) => <UnavailableNote key={m.id} compact info={`${competitionById(m.id)?.name ?? m.id}: ${m.message}`} />)}
              {comps.data.sources.length > 0 && <Text style={[font.tiny, { color: c.textFaint }]}>Källor: {comps.data.sources.map((s) => `${s.label} (${s.provider})`).join(', ')}</Text>}
            </>
          )}
        </>
      )}
      {mode === 'seasons' && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
            {leagues.slice(0, 18).map((l) => <Pill key={l.id} label={l.name} active={comp === l.id} onPress={() => setComp(l.id)} />)}
          </View>
          {seas.isFetching && !seas.data ? <Loading /> : seas.data && (
            <>
              {seas.data.data.columns.length > 0 && <CompTable d={seas.data.data} />}
              {seas.data.missing.map((m) => <UnavailableNote key={m.season} compact info={`${m.season}: ${m.message}`} />)}
            </>
          )}
        </>
      )}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Alla jämförelser räknas på färdigspelade matcher i källan. Pågående säsonger ändras över tid.</Text>
    </Screen>
  );
}
