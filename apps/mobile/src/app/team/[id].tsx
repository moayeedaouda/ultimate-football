import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { FormPills, StatTile } from '@/components/charts';
import { FixtureList } from '@/components/match';
import { Avatar, Card, Crest, Divider, FollowButton, KeyValue, Loading, Screen, SectionHeader, SourceTag, Tabs, UnavailableNote } from '@/components/ui';
import { dataOf, unavailable, useNews, useTeam } from '@/lib/api';
import { POSITION_LABEL, relativeTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';

type Tab = 'overview' | 'fixtures' | 'squad' | 'stats' | 'news';

export default function TeamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const t = useT();
  const lang = usePrefs((s) => s.language);
  const [tab, setTab] = useState<Tab>('overview');
  const q = useTeam(id);
  const news = useNews([id], []);
  const following = usePrefs((s) => s.teams.some((x) => x.id === id));
  const toggle = usePrefs((s) => s.toggleFollow);
  if (q.isPending) return <Loading label={t('loading')} />;
  const d = q.data;
  const teamRes = d?.team;
  const info = dataOf(teamRes);
  const team = info?.team;
  const name = team?.name ?? 'Lag';
  const form = d?.form;

  return (
    <>
      <Stack.Screen options={{ title: name }} />
      <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
          <Crest uri={team?.logo} name={name} size={64} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[font.h1, { color: c.text }]}>{name}</Text>
            <Text style={[font.small, { color: c.textDim }]}>{[team?.country, team?.venue?.name].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row' }}>
          <FollowButton following={following} onPress={() => toggle('teams', { id, name, image: team?.logo })} />
        </View>
        {unavailable(teamRes) && <UnavailableNote info={teamRes} />}
        <Tabs<Tab> tabs={[{ id: 'overview', label: t('overview') }, { id: 'fixtures', label: t('fixtures') }, { id: 'squad', label: t('squad') }, { id: 'stats', label: t('stats') }, { id: 'news', label: t('news') }]} value={tab} onChange={setTab} />

        {tab === 'overview' && (
          <>
            {form && (
              <Card style={{ padding: space(4), gap: space(3) }}>
                <SectionHeader title={t('form')} />
                <FormPills form={form.results} size={26} />
                <Text style={{ color: c.textDim }}>{form.points} poäng av {form.matches * 3} möjliga · mål {form.goalsFor}–{form.goalsAgainst}</Text>
              </Card>
            )}
            {d?.upcoming?.length ? <><SectionHeader title={t('upcoming')} /><FixtureList fixtures={d.upcoming.slice(0, 3)} /></> : null}
            {d?.recent?.length ? <><SectionHeader title={t('results')} /><FixtureList fixtures={d.recent.slice(0, 5)} /></> : null}
            <Card>
              <KeyValue label={t('coach')} value={team?.coach?.name} />
              <KeyValue label="Grundad" value={team?.founded} />
              <KeyValue label="Arena" value={team?.venue?.name} />
              <KeyValue label="Kapacitet" value={team?.venue?.capacity?.toLocaleString('sv-SE')} />
            </Card>
            <SectionHeader title={t('injuries')} icon="medkit" />
            {d && unavailable(d.injuries) ? <UnavailableNote info={d.injuries} compact /> : (dataOf(d?.injuries) ?? []).length === 0 ? <Text style={{ color: c.textDim }}>Inga rapporterade skador eller avstängningar.</Text> : (
              <Card>{dataOf(d?.injuries)!.map((p, i) => (
                <View key={p.id}>{i > 0 && <Divider />}
                  <View style={{ flexDirection: 'row', gap: space(3), padding: space(3), alignItems: 'center' }}>
                    <Avatar uri={p.photo} name={p.name} size={32} />
                    <View style={{ flex: 1 }}><Text style={{ color: c.text, fontWeight: '600' }}>{p.name}</Text><Text style={[font.tiny, { color: c.textDim }]}>{p.injury?.type} {p.injury?.reason ? `· ${p.injury.reason}` : ''}</Text></View>
                    <Text style={[font.tiny, { color: c.textFaint }]}>Källa: {p.injury?.source}</Text>
                  </View>
                </View>
              ))}</Card>
            )}
          </>
        )}
        {tab === 'fixtures' && (d && unavailable(d.fixtures) ? <UnavailableNote info={d.fixtures} /> : (
          <>
            <SectionHeader title={t('upcoming')} /><FixtureList fixtures={d?.upcoming ?? []} emptyText="Inga kommande matcher." />
            <SectionHeader title={t('results')} /><FixtureList fixtures={d?.recent ?? []} emptyText="Inga spelade matcher." />
          </>
        ))}
        {tab === 'squad' && (!info?.squad ? <UnavailableNote info="Truppen ingår inte i den anslutna datakällan." /> : (
          (['GK', 'DF', 'MF', 'FW'] as const).map((pos) => {
            const list = info.squad!.filter((p) => p.position === pos);
            if (!list.length) return null;
            return (
              <Card key={pos}>
                <Text style={[font.tiny, { color: c.textFaint, padding: space(4), paddingBottom: space(1) }]}>{POSITION_LABEL[pos]!.toUpperCase()}</Text>
                {list.map((p) => (
                  <Pressable key={p.id} onPress={() => router.push({ pathname: '/player/[id]', params: { id: p.id } })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), paddingHorizontal: space(4), paddingVertical: space(2) }}>
                    <Avatar uri={p.photo} name={p.name} size={36} />
                    <Text style={[font.body, { color: c.text, flex: 1 }]}>{p.name}</Text>
                    <Text style={[font.small, { color: c.textFaint }]}>{p.shirtNumber ?? ''}</Text>
                  </Pressable>
                ))}
              </Card>
            );
          })
        ))}
        {tab === 'stats' && (form ? (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              <StatTile label="Hemma: poäng/match" value={form.home.played ? (form.home.points / form.home.played).toFixed(2) : '–'} sub={`${form.home.played} matcher`} />
              <StatTile label="Borta: poäng/match" value={form.away.played ? (form.away.points / form.away.played).toFixed(2) : '–'} sub={`${form.away.played} matcher`} />
              <StatTile label="Gjorda mål/match" value={((form.home.goalsFor + form.away.goalsFor) / Math.max(1, form.home.played + form.away.played)).toFixed(2)} />
              <StatTile label="Insläppta/match" value={((form.home.goalsAgainst + form.away.goalsAgainst) / Math.max(1, form.home.played + form.away.played)).toFixed(2)} />
              <StatTile label="Hållna nollor (5 senaste)" value={form.cleanSheets} />
              <StatTile label="Mållösa (5 senaste)" value={form.failedToScore} />
            </View>
            <UnavailableNote compact info="xG, xGA, bollinnehav, passningsprocent och pressing per lag och säsong visas när en källa med avancerad statistik är ansluten." />
          </>
        ) : <UnavailableNote info="Ingen statistik tillgänglig." />)}
        {tab === 'news' && (unavailable(news.data) ? <UnavailableNote info={news.data} /> : (
          <Card>{(dataOf(news.data) ?? []).filter((n) => n.tags.includes(id)).slice(0, 15).map((n, i) => (
            <View key={n.id}>{i > 0 && <Divider />}
              <Pressable onPress={() => void WebBrowser.openBrowserAsync(n.url)} style={{ padding: space(4), gap: 3 }}>
                <Text style={{ color: c.text, fontWeight: '600' }}>{n.title}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Text style={[font.tiny, { color: c.textFaint }]}>{n.source} · {relativeTime(n.publishedAt, lang)}</Text><Ionicons name="open-outline" size={11} color={c.textFaint} /></View>
              </Pressable>
            </View>
          ))}</Card>
        ))}
        <SourceTag source={teamRes && !unavailable(teamRes) ? teamRes.source : undefined} />
      </Screen>
    </>
  );
}
