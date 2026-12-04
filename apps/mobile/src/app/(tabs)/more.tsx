import { router, type Href } from 'expo-router';
import { Text, View } from 'react-native';
import { MenuRow } from '@/components/feature';
import { Card, Divider, Screen, SectionHeader } from '@/components/ui';
import { useSources } from '@/lib/api';
import { font, space, useTheme } from '@/lib/theme';

type Item = { icon: Parameters<typeof MenuRow>[0]['icon']; title: string; sub: string; href: Href };

const GROUPS: Array<{ title: string; items: Item[] }> = [
  { title: 'Huvudmeny', items: [
    { icon: 'trophy', title: 'Ligor', sub: 'Ligakatalog med täckning per tävling', href: '/leagues' },
    { icon: 'person', title: 'Spelare', sub: 'Sök, följ och jämför spelare', href: '/players' },
    { icon: 'grid', title: 'Mina elvor', sub: 'Bygg, spara, dela och jämför startelvor', href: '/xi' },
    { icon: 'sparkles', title: 'AI-analytiker', sub: 'Frågor om matcher, TV, skador och statistik', href: '/ai' },
    { icon: 'star', title: 'Favoriter', sub: 'Klubbar, spelare, ligor, landslag och länder', href: '/favorites' },
  ] },
  { title: 'Verktyg', items: [
    { icon: 'flag', title: 'Landslag', sub: 'Sverige herr, dam, U21, U19 och mästerskap', href: '/national' },
    { icon: 'medkit', title: 'Skaderadar', sub: 'Skador, avstängningar och återkomster', href: '/injuries' },
    { icon: 'swap-horizontal', title: 'Transferradar', sub: 'Bekräftat skilt från rykten', href: '/transfers' },
    { icon: 'gift', title: 'Födelsedagar', sub: 'Spelare som fyller år', href: '/birthdays' },
    { icon: 'funnel', title: 'Smart Match Finder', sub: 'Hitta matcher efter lag, tid, TV och betydelse', href: '/finder' },
    { icon: 'git-branch', title: 'Tidslinje', sub: 'Allt om det du följer, i tidsordning', href: '/timeline' },
    { icon: 'stats-chart', title: 'Statistik och jämförelser', sub: 'Lag, ligor och säsonger', href: '/stats' },
    { icon: 'git-compare', title: 'Jämför spelare', sub: 'Per 90 minuter, sida vid sida', href: '/compare' },
  ] },
  { title: 'App', items: [
    { icon: 'settings-outline', title: 'Inställningar', sub: 'Tema, språk, notiser, startsida och dina data', href: '/settings' },
    { icon: 'information-circle-outline', title: 'Datakällor', sub: 'Vilka källor som är anslutna och vad de täcker', href: '/sources' },
  ] },
];

export default function More() {
  const { c } = useTheme();
  const sources = useSources();
  return (
    <Screen>
      {GROUPS.map((g) => (
        <View key={g.title} style={{ gap: space(3) }}>
          <SectionHeader title={g.title} />
          <Card>{g.items.map((it, i) => <View key={it.title}>{i > 0 && <Divider />}<MenuRow icon={it.icon} title={it.title} sub={it.sub} onPress={() => router.push(it.href)} /></View>)}</Card>
        </View>
      ))}
      {sources.data && (
        <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>
          Anslutna källor: {sources.data.football.map((s) => s.label).join(', ')}{sources.data.demo ? ' · TESTDATA aktiverat' : ''}
        </Text>
      )}
    </Screen>
  );
}
