import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { DateStrip, TestDataBadge, isDemo } from '@/components/feature';
import { MatchRow } from '@/components/match';
import { Card, Divider, Loading, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { useFinder } from '@/lib/api';
import { isoDate } from '@/lib/format';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

const TIMES: Array<[string, string | undefined, string | undefined]> = [['Hela dagen', undefined, undefined], ['Före 15', undefined, '15:00'], ['15–19', '15:00', '19:00'], ['Kväll 19+', '19:00', undefined]];

/** Smart Match Finder: filtrera på lag, liga, tid, status, TV och matchens betydelse – med motivering. */
export default function Finder() {
  const { c } = useTheme();
  const teams = usePrefs((s) => s.teams);
  const comps = usePrefs((s) => s.competitions);
  const [date, setDate] = useState(isoDate(new Date()));
  const [days, setDays] = useState(1);
  const [mine, setMine] = useState(false);
  const [tv, setTv] = useState(false);
  const [free, setFree] = useState(false);
  const [time, setTime] = useState(0);
  const [status, setStatus] = useState<string | undefined>();
  const [important, setImportant] = useState(false);
  const p = useMemo(() => ({
    date, days: String(days), tv: tv ? '1' : undefined, free: free ? '1' : undefined, from: TIMES[time]![1], to: TIMES[time]![2], status, min: important ? '8' : undefined,
    teams: mine && teams.length ? teams.map((x) => x.id).join(',') : undefined,
    competitions: mine && !teams.length && comps.length ? comps.map((x) => x.id).join(',') : undefined,
    follow: teams.map((x) => x.id).join(',') || undefined,
  }), [date, days, tv, free, time, status, important, mine, teams, comps]);
  const q = useFinder(p);
  return (
    <Screen header={<DateStrip value={date} onChange={setDate} back={2} forward={7} />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
        <Pill label="1 dag" active={days === 1} onPress={() => setDays(1)} />
        <Pill label="3 dagar" active={days === 3} onPress={() => setDays(3)} />
        <Pill label="7 dagar" active={days === 7} onPress={() => setDays(7)} />
        <Pill label="Mina lag/ligor" icon="star" active={mine} onPress={() => setMine(!mine)} />
        <Pill label="På TV" icon="tv" active={tv} onPress={() => setTv(!tv)} />
        <Pill label="Gratis-TV" active={free} onPress={() => setFree(!free)} />
        <Pill label="Viktiga matcher" icon="flame" active={important} onPress={() => setImportant(!important)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
        {TIMES.map(([l], i) => <Pill key={l} label={l} active={time === i} onPress={() => setTime(i)} />)}
        {([[undefined, 'Alla'], ['live', 'Live'], ['upcoming', 'Kommande'], ['finished', 'Spelade']] as Array<[string | undefined, string]>).map(([s, l]) => <Pill key={l} label={l} active={status === s} onPress={() => setStatus(s)} />)}
      </View>
      {q.data && !q.data.tvConfigured && (tv || free) && <UnavailableNote compact info="Ingen verifierad TV-tablå är ansluten – TV-filtret ger därför inga träffar." />}
      {q.data?.unavailable && <UnavailableNote compact info={q.data.unavailable} />}
      <SectionHeader title={q.data ? `${q.data.data.length} matcher` : 'Matcher'} icon="funnel" />
      {q.isPending ? <Loading /> : q.data?.data.length === 0 ? <Text style={{ color: c.textDim }}>Inga matcher matchar filtren.</Text> : (
        <Card>{q.data?.data.map((x, i) => (
          <View key={x.fixture.id}>{i > 0 && <Divider />}
            <MatchRow f={x.fixture} showCompetition />
            <View style={{ paddingHorizontal: space(4), paddingBottom: space(3), gap: 3 }}>
              <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center', flexWrap: 'wrap' }}>
                <Text style={[font.tiny, { color: c.accent }]}>Betydelse {x.importance.score}</Text>
                {x.importance.reasons.length > 0 && <Text style={[font.tiny, { color: c.textDim, fontWeight: '500' }]}>{x.importance.reasons.join(' · ')}</Text>}
                <TestDataBadge show={isDemo(x.fixture.id)} />
              </View>
              {x.broadcasts.length > 0 && <Text style={[font.tiny, { color: c.textDim }]}>TV: {x.broadcasts.map((b) => b.channel.name).join(', ')}</Text>}
            </View>
          </View>
        ))}</Card>
      )}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Betydelsen räknas ur tävlingens popularitet, tabelläge, cupomgång och om du följer lagen – skälen visas alltid. Tider i svensk tid.</Text>
    </Screen>
  );
}
