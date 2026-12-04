import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { MenuRow } from '@/components/feature';
import { Card, Crest, Divider, FollowButton, Loading, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { useNational } from '@/lib/api';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

/** Landslagscenter: Sveriges landslag och mästerskap/kval. Trupper kräver licensierad källa. */
export default function National() {
  const { c } = useTheme();
  const q = useNational();
  const prefs = usePrefs();
  if (q.isPending) return <Loading />;
  const d = q.data;
  const groups = [
    { title: 'Herrar', items: d?.tournaments.filter((t) => !t.women && !t.youth) ?? [] },
    { title: 'Damer', items: d?.tournaments.filter((t) => t.women) ?? [] },
    { title: 'Ungdom (U21/U19)', items: d?.tournaments.filter((t) => t.youth) ?? [] },
  ];
  return (
    <Screen>
      <SectionHeader title="Sverige" icon="flag" />
      {d?.featured.length ? (
        <Card>{d.featured.map((t, i) => (
          <View key={t.id}>{i > 0 && <Divider />}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
              <Crest uri={t.logo} name={t.name} size={30} />
              <Text onPress={() => router.push({ pathname: '/team/[id]', params: { id: t.id } })} style={[font.body, { color: c.text, fontWeight: '600', flex: 1 }]}>{t.name}</Text>
              <FollowButton following={prefs.isFollowing('nationalTeams', t.id)} onPress={() => prefs.toggleFollow('nationalTeams', { id: t.id, name: t.name, image: t.logo, subtitle: 'Landslag' })} />
            </View>
          </View>
        ))}</Card>
      ) : <UnavailableNote info={d?.note ?? 'Landslagsdata saknas.'} />}
      {groups.map((g) => g.items.length > 0 && (
        <View key={g.title} style={{ gap: space(3) }}>
          <SectionHeader title={`Mästerskap och kval – ${g.title}`} icon="trophy" />
          <Card>{g.items.map((t, i) => (
            <View key={t.id}>{i > 0 && <Divider />}
              <MenuRow icon="trophy-outline" title={t.name} sub={`Säsong ${t.season}${t.covered ? '' : ' · ingen ansluten källa'}`} onPress={() => router.push({ pathname: '/league/[id]', params: { id: t.id } })} />
            </View>
          ))}</Card>
        </View>
      ))}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Matcher och resultat för VM och EM visas från öppen data (openfootball) när den finns. Trupper, landskamper och mål för landslaget kräver en licensierad källa.</Text>
    </Screen>
  );
}
