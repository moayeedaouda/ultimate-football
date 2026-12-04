import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { DateStrip, Field, TvEntryCard } from '@/components/feature';
import { ErrorState, Loading, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { unavailable, useTv, useTvWhere } from '@/lib/api';
import { isoDate } from '@/lib/format';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

/**
 * TV-guide för Sverige. Visar bara sändningar som en ansluten tablå, rättighetsinnehavare eller
 * redaktionellt verifierad källa anger – aldrig gissade kanaler, tider eller kommentatorer.
 */
export default function TvGuide() {
  const { c } = useTheme();
  const [date, setDate] = useState(isoDate(new Date()));
  const [only, setOnly] = useState(true);
  const [free, setFree] = useState(false);
  const [mine, setMine] = useState(false);
  const [channel, setChannel] = useState<string | undefined>();
  const [text, setText] = useState('');
  const teams = usePrefs((s) => s.teams);
  const comps = usePrefs((s) => s.competitions);
  const tv = useTv(date, { only, free, channels: channel });
  const where = useTvWhere(text);
  const guide = tv.data && !unavailable(tv.data) ? tv.data : undefined;
  const entries = guide?.entries ?? [];
  const channels = useMemo(() => (guide?.channels ?? []).map((ch) => [ch.id, ch.name] as [string, string]), [guide]);
  const followed = new Set([...teams.map((x) => x.id), ...comps.map((x) => x.id)]);
  const shown = mine ? entries.filter((e) => followed.has(e.fixture.home.id) || followed.has(e.fixture.away.id) || followed.has(e.fixture.competition.id)) : entries;

  return (
    <Screen header={<DateStrip value={date} onChange={setDate} back={1} forward={7} />} onRefresh={() => void tv.refetch()} refreshing={tv.isRefetching}>
      <SectionHeader title="Var kan jag se matchen?" icon="search" />
      <Field value={text} onChange={setText} placeholder="Skriv lag eller match, t.ex. Malmö" />
      {text.trim().length >= 2 && (
        where.isPending ? <Loading /> : where.data && unavailable(where.data) ? <UnavailableNote info={where.data} compact /> : where.data && 'results' in where.data && (
          where.data.results.length === 0 ? <Text style={{ color: c.textDim }}>Ingen kommande match för "{text}" hittades i anslutna data.</Text> :
          <View style={{ gap: space(3) }}>{where.data.results.slice(0, 5).map((e) => <TvEntryCard key={e.fixture.id} e={e} />)}</View>
        )
      )}

      <SectionHeader title="Tablå" icon="tv" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
        <Pill label="Bara matcher på TV" active={only} onPress={() => setOnly(!only)} />
        <Pill label="Gratis" active={free} onPress={() => setFree(!free)} />
        <Pill label="Mina lag" icon="star" active={mine} onPress={() => setMine(!mine)} />
      </View>
      {channels.length > 1 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
          <Pill label="Alla kanaler" active={!channel} onPress={() => setChannel(undefined)} />
          {channels.map(([id, name]) => <Pill key={id} label={name} active={channel === id} onPress={() => setChannel(id)} />)}
        </View>
      )}
      {tv.isPending ? <Loading /> : tv.isError ? <ErrorState error={tv.error} onRetry={() => void tv.refetch()} /> : unavailable(tv.data) ? <UnavailableNote info={tv.data} /> : shown.length === 0 ? (
        <Text style={{ color: c.textDim }}>{only ? 'Inga sändningar den här dagen i anslutna tablåer.' : 'Inga matcher den här dagen.'}</Text>
      ) : shown.map((e) => <TvEntryCard key={e.fixture.id} e={e} />)}
      {guide?.errors.map((e) => <UnavailableNote key={e} compact info={e} />)}
      {guide && guide.sources.length > 0 && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Tablåkällor: {guide.sources.map((s) => `${s.name}${s.official ? ' (officiell)' : ''}`).join(', ')}</Text>}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500', lineHeight: 16 }]}>
        Bekräftad = uppgiften kommer från kanalens/rättighetsinnehavarens egen tablå eller verifierad redaktionell källa. Ej bekräftad = tablå från tredje part. Kommentatorer, programledare och experter visas bara när tablån anger dem. Alla tider i svensk tid.
      </Text>
    </Screen>
  );
}
