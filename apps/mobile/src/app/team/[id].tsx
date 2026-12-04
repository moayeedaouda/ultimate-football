import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { FormPills, StatTile } from '@/components/charts';
import { FixtureList } from '@/components/match';
import { Avatar, Card, Crest, Divider, FollowButton, KeyValue, Loading, Pill, Screen, SectionHeader, SourceTag, Tabs, UnavailableNote } from '@/components/ui';
import { CalendarButton, CoverageNote, DifficultyStrip, StreakList } from '@/components/insights';
import { AvailabilityRow, Badge, SourceLine, TestDataBadge, isDemo } from '@/components/feature';
import { dataOf, unavailable, useAvailability, useNews, useTeam, useTeamInsights, useTeamStats, useTeamTransfers } from '@/lib/api';
import { POSITION_LABEL, relativeTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';

type Tab = 'overview' | 'fixtures' | 'squad' | 'availability' | 'transfers' | 'stats' | 'news';

export default function TeamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const t = useT();
  const lang = usePrefs((s) => s.language);
  const [tab, setTab] = useState<Tab>('overview');
  const q = useTeam(id);
  const insights = useTeamInsights(id);
  const news = useNews([id], []);
  const following = usePrefs((s) => s.teams.some((x) => x.id === id));
  const toggle = usePrefs((s) => s.toggleFollow);
  const followingNat = usePrefs((s) => s.nationalTeams.some((x) => x.id === id));
  const avail = useAvailability(id);
  const transfers = useTeamTransfers(id);
  const stats = useTeamStats(id);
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
        <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
          {team?.national
            ? <FollowButton following={followingNat} onPress={() => toggle('nationalTeams', { id, name, image: team?.logo, subtitle: 'Landslag' })} />
            : <FollowButton following={following} onPress={() => toggle('teams', { id, name, image: team?.logo, subtitle: team?.country })} />}
          <Pill label="Kopplingar" icon="git-network-outline" onPress={() => router.push({ pathname: '/graph/[id]', params: { id } })} />
          <TestDataBadge show={isDemo(id)} />
        </View>
        {unavailable(teamRes) && <UnavailableNote info={teamRes} />}
        <Tabs<Tab> tabs={[{ id: 'overview', label: t('overview') }, { id: 'fixtures', label: t('fixtures') }, { id: 'squad', label: t('squad') }, { id: 'availability', label: 'Skador' }, { id: 'transfers', label: 'Övergångar' }, { id: 'stats', label: t('stats') }, { id: 'news', label: t('news') }]} value={tab} onChange={setTab} />

        {tab === 'overview' && (
          <>
            {form && (
              <Card style={{ padding: space(4), gap: space(3) }}>
                <SectionHeader title={t('form')} />
                <FormPills form={form.results} size={26} />
                <Text style={{ color: c.textDim }}>{form.points} poäng av {form.matches * 3} möjliga · mål {form.goalsFor}–{form.goalsAgainst}</Text>
              </Card>
            )}
            {(() => {
              const ins = dataOf(insights.data);
              if (!ins) return null;
              return (
                <>
                  {ins.streaks.length > 0 && (
                    <Card style={{ padding: space(4), gap: space(3) }}>
                      <SectionHeader title="Sviter" icon="flame" />
                      <StreakList streaks={ins.streaks} max={5} />
                      <CoverageNote asOf={ins.asOf} missingResults={ins.missingResults} />
                      <SourceTag source={insights.data && !unavailable(insights.data) ? insights.data.source : undefined} />
                    </Card>
                  )}
                  {ins.difficulty.length > 0 && (
                    <Card style={{ padding: space(4), gap: space(3) }}>
                      <SectionHeader title="Kommande motstånd" icon="speedometer" />
                      <DifficultyStrip items={ins.difficulty} />
                      <CoverageNote asOf={ins.asOf} missingResults={ins.missingResults} />
                    </Card>
                  )}
                </>
              );
            })()}
            <View style={{ flexDirection: 'row' }}><CalendarButton path={`/teams/${encodeURIComponent(id)}/calendar.ics`} label="Lagets matcher i kalendern" /></View>
            {d?.upcoming?.length ? <><SectionHeader title={t('upcoming')} /><FixtureList fixtures={d.upcoming.slice(0, 3)} /></> : null}
            {d?.recent?.length ? <><SectionHeader title={t('results')} /><FixtureList fixtures={d.recent.slice(0, 5)} /></> : null}
            <Card>
              <KeyValue label={t('coach')} value={team?.coach?.name} />
              <KeyValue label="Grundad" value={team?.founded} />
              <KeyValue label="Arena" value={team?.venue?.name} />
              <KeyValue label="Kapacitet" value={team?.venue?.capacity?.toLocaleString('sv-SE')} />
            </Card>
            <SectionHeader title={t('injuries')} icon="medkit" action="Alla" onAction={() => setTab('availability')} />
            {avail.isPending ? <Loading /> : unavailable(avail.data) ? <UnavailableNote info={avail.data} compact /> : (dataOf(avail.data) ?? []).length === 0 ? <Text style={{ color: c.textDim }}>Inga rapporterade skador eller avstängningar.</Text> : (
              <Card>{dataOf(avail.data)!.slice(0, 4).map((r, i) => <View key={r.id}>{i > 0 && <Divider />}<AvailabilityRow r={r} /></View>)}</Card>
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
        {tab === 'availability' && (avail.isPending ? <Loading /> : unavailable(avail.data) ? <UnavailableNote info={avail.data} /> : (
          <>
            {(dataOf(avail.data) ?? []).length === 0 ? <Text style={{ color: c.textDim }}>Inga rapporterade skador eller avstängningar.</Text> : (
              <Card>{dataOf(avail.data)!.map((r, i) => <View key={r.id}>{i > 0 && <Divider />}<AvailabilityRow r={r} /></View>)}</Card>
            )}
            <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Status och källa visas för varje spelare. "Tillbaka i truppen" härleds ur den senast publicerade startelvan/truppen.</Text>
          </>
        ))}
        {tab === 'transfers' && (transfers.isPending ? <Loading /> : transfers.data && (
          <>
            {transfers.data.confirmedUnavailable && <UnavailableNote compact info={transfers.data.confirmedUnavailable} />}
            {transfers.data.radar.confirmed.length > 0 && (
              <Card>{transfers.data.radar.confirmed.slice(0, 30).map((tr, i) => (
                <View key={tr.id}>{i > 0 && <Divider />}
                  <Pressable onPress={() => router.push({ pathname: '/player/[id]', params: { id: tr.player.id } })} style={{ padding: space(4), gap: 3 }}>
                    <View style={{ flexDirection: 'row', gap: space(2) }}><Badge label={tr.to?.id === id ? 'In' : 'Ut'} color={tr.to?.id === id ? c.win : c.away} /><TestDataBadge show={tr.source.kind === 'demo'} /></View>
                    <Text style={{ color: c.text, fontWeight: '600' }}>{tr.player.name}</Text>
                    <Text style={[font.small, { color: c.textDim }]}>{tr.from?.name ?? '?'} → {tr.to?.name ?? '?'}{tr.type ? ` · ${tr.type}` : ''}{tr.date ? ` · ${tr.date}` : ''}</Text>
                    <SourceLine name={tr.source.name} kind={tr.source.kind} url={tr.source.url} />
                  </Pressable>
                </View>
              ))}</Card>
            )}
            {[...transfers.data.radar.official, ...transfers.data.radar.reports, ...transfers.data.radar.rumours].slice(0, 15).map((n) => (
              <Card key={n.id} onPress={() => void WebBrowser.openBrowserAsync(n.url)} style={{ padding: space(4), gap: 4 }}>
                <Badge label={n.status === 'confirmed' ? 'Officiellt' : n.status === 'rumour' ? 'Rykte' : 'Uppgift – ej bekräftad'} color={n.status === 'confirmed' ? c.win : n.status === 'rumour' ? c.warning : c.away} />
                <Text style={{ color: c.text }}>{n.title}</Text>
                <SourceLine name={n.source} kind={n.sourceKind} at={n.publishedAt} />
              </Card>
            ))}
            {transfers.data.radar.confirmed.length + transfers.data.radar.official.length + transfers.data.radar.reports.length + transfers.data.radar.rumours.length === 0 && <Text style={{ color: c.textDim }}>Inga övergångar i anslutna källor.</Text>}
          </>
        ))}
        {tab === 'stats' && dataOf(stats.data) && (() => {
          const sd = dataOf(stats.data)!;
          return (
            <Card style={{ padding: space(4), gap: space(2) }}>
              <SectionHeader title={`Form Index: ${sd.formIndex.index ?? '–'}`} icon="pulse" />
              {sd.formIndex.components.map((x) => <Text key={x.label} style={[font.small, { color: c.textDim, fontWeight: '400' }]}>{x.label}: {x.value} (vikt {Math.round(x.weight * 100)}%)</Text>)}
              <Text style={[font.tiny, { color: c.textFaint }]}>{sd.formIndex.note}</Text>
              <Divider />
              {([['Totalt', sd.splits.total], ['Hemma', sd.splits.home], ['Borta', sd.splits.away], ['Senaste 5', sd.splits.last5], ['Senaste 10', sd.splits.last10]] as const).map(([l, x]) => (
                <Text key={l} style={{ color: c.text }}>{l}: {x.played} m · {x.won}V {x.drawn}O {x.lost}F · {x.goalsFor}–{x.goalsAgainst} · {x.ppg ?? '–'} p/m</Text>
              ))}
              {sd.splits.halves && <Text style={[font.small, { color: c.textDim }]}>Halvlekar ({sd.splits.halves.matches} m): 1:a {sd.splits.halves.firstHalf.for}–{sd.splits.halves.firstHalf.against}, 2:a {sd.splits.halves.secondHalf.for}–{sd.splits.halves.secondHalf.against}</Text>}
            </Card>
          );
        })()}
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
