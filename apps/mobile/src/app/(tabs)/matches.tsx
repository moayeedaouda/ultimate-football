import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { FixtureList } from '@/components/match';
import { ErrorState, Loading, Pill, Screen, SourceTag, UnavailableNote } from '@/components/ui';
import { dataOf, unavailable, useFixtures, useLive } from '@/lib/api';
import { addDays, isFinished, isLive, isoDate } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';

type Filter = 'all' | 'live' | 'favorites' | 'finished' | 'upcoming';

export default function Matches() {
  const { c } = useTheme();
  const t = useT();
  const qc = useQueryClient();
  const lang = usePrefs((s) => s.language);
  const teams = usePrefs((s) => s.teams);
  const comps = usePrefs((s) => s.competitions);
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const date = isoDate(addDays(new Date(), offset));
  const fx = useFixtures(date, offset === 0);
  const live = useLive();
  const days = useMemo(() => Array.from({ length: 11 }, (_, i) => i - 3), []);

  const list = useMemo(() => {
    let l = dataOf(fx.data) ?? [];
    // Slå ihop färskare livedata om den finns (livekällan uppdateras oftare).
    const liveMap = new Map((dataOf(live.data) ?? []).map((f) => [f.id, f]));
    l = l.map((f) => liveMap.get(f.id) ?? f);
    const followed = new Set([...teams.map((x) => x.id), ...comps.map((x) => x.id)]);
    switch (filter) {
      case 'live': return l.filter((f) => isLive(f.status));
      case 'favorites': return l.filter((f) => followed.has(f.home.id) || followed.has(f.away.id) || followed.has(f.competition.id));
      case 'finished': return l.filter((f) => isFinished(f.status));
      case 'upcoming': return l.filter((f) => f.status === 'scheduled');
      default: return l;
    }
  }, [fx.data, live.data, filter, teams, comps]);

  const header = (
    <View style={{ backgroundColor: c.surface, borderBottomWidth: 1, borderColor: c.border, paddingVertical: space(2), gap: space(2) }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space(3), gap: space(1.5) }}>
        {days.map((d) => {
          const dt = addDays(new Date(), d);
          const active = d === offset;
          const label = d === 0 ? t('todayShort') : d === -1 ? t('yesterday') : d === 1 ? t('tomorrow') : dt.toLocaleDateString(lang === 'sv' ? 'sv-SE' : 'en-GB', { weekday: 'short' });
          return (
            <Pressable key={d} onPress={() => setOffset(d)} style={{ alignItems: 'center', paddingHorizontal: space(3), paddingVertical: space(1.5), borderRadius: radius.md, backgroundColor: active ? c.accent : 'transparent', minWidth: 54 }}>
              <Text style={[font.tiny, { color: active ? c.accentText : c.textDim }]}>{label}</Text>
              <Text style={[font.h3, { color: active ? c.accentText : c.text }]}>{dt.getDate()}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space(3), gap: space(2) }}>
        {([['all', 'Alla'], ['live', t('live')], ['favorites', 'Följda'], ['upcoming', 'Kommande'], ['finished', 'Spelade']] as Array<[Filter, string]>).map(([id, label]) => (
          <Pill key={id} label={label} active={filter === id} onPress={() => setFilter(id)} icon={id === 'live' ? 'radio' : undefined} />
        ))}
      </ScrollView>
    </View>
  );

  return (
    <Screen header={header} onRefresh={() => void qc.invalidateQueries({ queryKey: ['fixtures', date] })} refreshing={fx.isRefetching}>
      {filter === 'live' && unavailable(live.data) && <UnavailableNote info={live.data} />}
      {fx.isPending ? <Loading label={t('loading')} /> : fx.isError ? <ErrorState error={fx.error} onRetry={() => void fx.refetch()} /> : unavailable(fx.data) ? <UnavailableNote info={fx.data} /> : (
        <>
          <FixtureList fixtures={list} emptyText={filter === 'live' ? 'Inga livematcher just nu.' : 'Inga matcher för valt datum och filter.'} />
          <SourceTag source={fx.data?.source} />
        </>
      )}
    </Screen>
  );
}
