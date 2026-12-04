import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { AvailabilityRow } from '@/components/feature';
import { Card, Crest, Divider, Loading, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { useInjuryRadar } from '@/lib/api';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

type Filter = 'all' | 'injured' | 'reported' | 'suspended' | 'back';

/** Injury Radar: skador, avstängningar och återkomster i följda lag – alltid med källa och status. */
export default function Injuries() {
  const { c } = useTheme();
  const teams = usePrefs((s) => s.teams);
  const nat = usePrefs((s) => s.nationalTeams);
  const ids = [...teams, ...nat].map((x) => x.id).slice(0, 20);
  const radar = useInjuryRadar(ids);
  const [filter, setFilter] = useState<Filter>('all');
  const match = (st: string) => filter === 'all' || (filter === 'injured' ? st === 'injured' || st === 'doubtful' : filter === 'back' ? st === 'back-training' || st === 'back-squad' : st === filter);
  if (!ids.length) return <Screen><UnavailableNote info="Följ lag under Favoriter för att se skaderadarn." /><Pill label="Välj favoriter" active onPress={() => router.push('/favorites')} /></Screen>;
  return (
    <Screen onRefresh={() => void radar.refetch()} refreshing={radar.isRefetching}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
        {([['all', 'Alla'], ['injured', 'Skadade/osäkra'], ['reported', 'Rapporterat i media'], ['suspended', 'Avstängda'], ['back', 'Tillbaka']] as Array<[Filter, string]>).map(([id, l]) => <Pill key={id} label={l} active={filter === id} onPress={() => setFilter(id)} />)}
      </View>
      {radar.isPending ? <Loading /> : (
        <>
          {(radar.data?.groups ?? []).map((g) => {
            const rows = g.records.filter((r) => match(r.status));
            if (!rows.length) return null;
            return (
              <View key={g.team?.id ?? 'okänt'} style={{ gap: space(2) }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                  {g.team && <Crest uri={g.team.logo} name={g.team.name} size={22} />}
                  <SectionHeader title={g.team?.name ?? 'Okänt lag'} />
                </View>
                <Card>{rows.map((r, i) => <View key={r.id}>{i > 0 && <Divider />}<AvailabilityRow r={r} /></View>)}</Card>
              </View>
            );
          })}
          {radar.data && radar.data.groups.every((g) => !g.records.some((r) => match(r.status))) && <Text style={{ color: c.textDim }}>Inga poster för valt filter.</Text>}
          {radar.data?.unavailable.map((u) => <UnavailableNote key={u.team} compact info={`${teams.find((t) => t.id === u.team)?.name ?? u.team}: ${u.message}`} />)}
        </>
      )}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500', lineHeight: 16 }]}>
        Skadad = bekräftad av datakälla eller officiell källa. Rapporterat = uppgift i media, inte bekräftad. Tillbaka i truppen härleds ur publicerad startelva/trupp. Förväntad återkomst visas bara när källan anger den.
      </Text>
    </Screen>
  );
}
