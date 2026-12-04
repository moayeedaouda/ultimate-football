import { Ionicons } from '@expo/vector-icons';
import type { Capability, MatchDetail, TeamMatchStatKey } from '@ufa/core';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { CompareBar, FormPills, Pitch, ProbabilityBar, StandingsTable, StatTile } from '@/components/charts';
import { EventTimeline, ScoreHeader } from '@/components/match';
import { Card, Divider, ErrorState, Loading, Screen, SectionHeader, SourceTag, Tabs, UnavailableNote } from '@/components/ui';
import { ClusterCard, TestDataBadge, TvEntryCard, isDemo } from '@/components/feature';
import { RatingsView } from '@/components/ratings';
import { dataOf, unavailable, useAnalysis, useImpact, useMatch, useMatchNews, useMatchTv, usePrediction, useRatings, useSources } from '@/lib/api';
import { capabilityText } from '@/lib/capabilities';
import { isFinished, pct, STAT_LABEL } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { font, radius, space, useTheme } from '@/lib/theme';

type Tab = 'overview' | 'events' | 'stats' | 'lineups' | 'ratings' | 'tactical' | 'news' | 'tv' | 'post' | 'impact' | 'analysis' | 'comments';

const STAT_ORDER: TeamMatchStatKey[] = ['possession', 'xg', 'shots', 'shotsOnTarget', 'shotsOffTarget', 'blockedShots', 'shotsInsideBox', 'corners', 'passes', 'passesAccurate', 'passAccuracy', 'tackles', 'duelsWon', 'fouls', 'freeKicks', 'offsides', 'saves', 'yellowCards', 'redCards'];

function Missing({ md, cap }: { md: MatchDetail; cap: Capability }) {
  if (!md.missing.includes(cap)) return null;
  return <UnavailableNote info={{ reason: 'not-provided', message: capabilityText(cap) }} />;
}

export default function MatchCenter() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const t = useT();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>('overview');
  const q = useMatch(id);
  const md = dataOf(q.data);
  const upcoming = md?.fixture.status === 'scheduled';
  const pred = usePrediction(id, !!md && (tab === 'analysis' || tab === 'overview'));
  const impact = useImpact(id, tab === 'impact');
  const sources = useSources();
  const ratings = useRatings(id, tab === 'ratings');
  const tv = useMatchTv(id, tab === 'tv' || tab === 'overview');
  const news = useMatchNews(id, tab === 'news');
  const post = useAnalysis(id, tab === 'post');

  if (q.isPending) return <Loading label={t('loading')} />;
  if (q.isError) return <Screen><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Screen>;
  if (unavailable(q.data) || !md) return <Screen>{unavailable(q.data) && <UnavailableNote info={q.data} />}</Screen>;
  const f = md.fixture;
  const p = dataOf(pred.data);

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'overview', label: t('overview') }, { id: 'events', label: 'Live-händelser' }, { id: 'stats', label: t('stats') }, { id: 'lineups', label: t('lineups') },
    { id: 'ratings', label: t('ratings') }, { id: 'tactical', label: 'Taktik' }, { id: 'news', label: t('news') }, { id: 'tv', label: 'TV' },
    ...(isFinished(f.status) ? [{ id: 'post' as Tab, label: 'Eftermatch' }] : []),
    { id: 'impact', label: t('tableImpact') }, { id: 'analysis', label: upcoming ? 'Prognos' : t('analysis') }, { id: 'comments', label: t('comments') },
  ];
  const tvEntry = tv.data && !unavailable(tv.data) ? tv.data : undefined;

  const keyEvents = (md.events ?? []).filter((e) => e.type !== 'substitution');
  const pitchWidth = Math.min(width - space(8), 420);

  return (
    <>
      <Stack.Screen options={{ title: `${f.home.shortName ?? f.home.name} – ${f.away.shortName ?? f.away.name}` }} />
      <Screen header={<><ScoreHeader f={f} /><View style={{ paddingHorizontal: space(3), paddingVertical: space(2), backgroundColor: c.surface }}><Tabs tabs={tabs} value={tab} onChange={setTab} /></View></>} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
        {tab === 'overview' && (
          <>
            {isDemo(f.id) && <TestDataBadge />}
            {md.notes?.map((n) => <UnavailableNote key={n} compact info={n} />)}
            {tvEntry && tvEntry.broadcasts.length > 0 && (
              <Card style={{ padding: space(4), gap: 4 }} onPress={() => setTab('tv')}>
                <SectionHeader title="Visas på" icon="tv" action="Detaljer" onAction={() => setTab('tv')} />
                <Text style={{ color: c.textDim }}>{tvEntry.broadcasts.map((b) => `${b.channel.name}${b.status === 'confirmed' ? '' : ' (ej bekräftad)'}`).join(' · ')}</Text>
              </Card>
            )}
            {keyEvents.length > 0 && <Card style={{ paddingHorizontal: space(4), paddingVertical: space(2) }}><EventTimeline events={keyEvents} homeId={f.home.id} /></Card>}
            {md.stats && (
              <Card style={{ padding: space(4), gap: space(4) }}>
                <SectionHeader title="Nyckelstatistik" />
                {(['possession', 'xg', 'shots', 'shotsOnTarget', 'corners'] as TeamMatchStatKey[]).map((k) => (
                  <CompareBar key={k} label={STAT_LABEL[k]!} home={md.stats!.home[k]} away={md.stats!.away[k]} format={(v) => (k === 'possession' ? `${v}%` : k === 'xg' ? v.toFixed(2) : String(v))} />
                ))}
              </Card>
            )}
            {upcoming && p?.form && (
              <Card style={{ padding: space(4), gap: space(3) }}>
                <SectionHeader title="Form (senaste 5)" />
                {(['home', 'away'] as const).map((s) => (
                  <View key={s} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={[font.body, { color: c.text }]}>{f[s].shortName ?? f[s].name}</Text>
                    <FormPills form={p.form[s].results} />
                  </View>
                ))}
              </Card>
            )}
            {upcoming && p?.prediction && (
              <Card style={{ padding: space(4), gap: space(3) }} onPress={() => setTab('analysis')}>
                <SectionHeader title={t('prediction')} icon="telescope" action="Detaljer" onAction={() => setTab('analysis')} />
                <ProbabilityBar home={p.prediction.probabilities.home} draw={p.prediction.probabilities.draw} away={p.prediction.probabilities.away} labels={[f.home.shortName ?? f.home.name, 'Oavgjort', f.away.shortName ?? f.away.name]} />
              </Card>
            )}
            {!md.stats && !keyEvents.length && !upcoming && <Missing md={md} cap="events" />}
            <Card style={{ padding: space(4), gap: space(2) }}>
              <Pressable onPress={() => router.push({ pathname: '/ai', params: { fixtureId: f.id, title: `${f.home.name} – ${f.away.name}` } })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
                <Ionicons name="sparkles" size={20} color={c.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={[font.h3, { color: c.text }]}>Fråga AI om matchen</Text>
                  <Text style={[font.small, { color: c.textDim, fontWeight: '400' }]}>{isFinished(f.status) ? 'Varför vann laget? Vem var bäst? Vad säger xG?' : 'Form, styrkor, svagheter och statistisk prognos'}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
              </Pressable>
            </Card>
          </>
        )}

        {tab === 'stats' && (
          <>
            <Missing md={md} cap="matchStats" />
            {md.stats && (
              <Card style={{ padding: space(4), gap: space(4) }}>
                {STAT_ORDER.map((k) => (
                  <CompareBar key={k} label={STAT_LABEL[k] ?? k} home={md.stats!.home[k]} away={md.stats!.away[k]} higherIsBetter={!['fouls', 'yellowCards', 'redCards', 'offsides'].includes(k)} format={(v) => (k === 'possession' || k === 'passAccuracy' ? `${v}%` : k === 'xg' ? v.toFixed(2) : String(v))} />
                ))}
              </Card>
            )}
            {md.stats && md.stats.home.xg === undefined && <UnavailableNote info={capabilityText('xg')} compact />}
          </>
        )}

        {tab === 'lineups' && (
          <>
            <Missing md={md} cap="lineups" />
            {md.lineups && md.lineups.length > 0 && (
              <>
                <Card style={{ padding: space(3), alignItems: 'center', gap: space(2) }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', width: '100%', paddingHorizontal: space(2) }}>
                    <Text style={[font.small, { color: c.home }]}>{f.home.shortName ?? f.home.name} · {md.lineups[0]?.formation ?? '–'}</Text>
                    <Text style={[font.small, { color: c.away }]}>{md.lineups[1]?.formation ?? '–'} · {f.away.shortName ?? f.away.name}</Text>
                  </View>
                  <Pitch home={md.lineups.find((l) => l.teamId === f.home.id) ?? md.lineups[0]!} away={md.lineups.find((l) => l.teamId === f.away.id)} width={pitchWidth} />
                </Card>
                {md.lineups.map((l) => (
                  <Card key={l.teamId}>
                    <View style={{ padding: space(4), gap: 2 }}>
                      <Text style={[font.h3, { color: c.text }]}>{l.teamId === f.home.id ? f.home.name : f.away.name}</Text>
                      {l.coach && <Text style={[font.small, { color: c.textDim }]}>{t('coach')}: {l.coach.name}</Text>}
                    </View>
                    <Divider />
                    <Text style={[font.tiny, { color: c.textFaint, padding: space(4), paddingBottom: space(1) }]}>AVBYTARE</Text>
                    {l.substitutes.map((s) => (
                      <Pressable key={s.player.id} onPress={() => router.push({ pathname: '/player/[id]', params: { id: s.player.id } })} style={{ flexDirection: 'row', paddingHorizontal: space(4), paddingVertical: space(2), gap: space(3) }}>
                        <Text style={[font.small, { color: c.textFaint, width: 24 }]}>{s.number ?? ''}</Text>
                        <Text style={[font.body, { color: c.text, flex: 1 }]}>{s.player.name}</Text>
                        <Text style={[font.tiny, { color: c.textFaint }]}>{s.position ?? ''}</Text>
                      </Pressable>
                    ))}
                  </Card>
                ))}
              </>
            )}
          </>
        )}

        {tab === 'events' && (
          <>
            <Missing md={md} cap="events" />
            {md.events && md.events.length > 0 && <Card style={{ paddingHorizontal: space(4), paddingVertical: space(2) }}><EventTimeline events={md.events} homeId={f.home.id} /></Card>}
            {md.events?.length === 0 && <Text style={{ color: c.textDim }}>Inga händelser ännu.</Text>}
          </>
        )}

        {tab === 'ratings' && (
          ratings.isPending ? <Loading label="Räknar betyg…" /> : unavailable(ratings.data) ? <UnavailableNote info={ratings.data} /> : dataOf(ratings.data) ? (
            <RatingsView r={dataOf(ratings.data)!} names={{ home: { id: f.home.id, name: f.home.name }, away: { id: f.away.id, name: f.away.name } }} />
          ) : null
        )}

        {tab === 'tv' && (
          tv.isPending ? <Loading /> : unavailable(tv.data) ? <UnavailableNote info={tv.data} /> : tvEntry ? <TvEntryCard e={tvEntry} /> : null
        )}

        {tab === 'news' && (
          news.isPending ? <Loading /> : news.data && unavailable(news.data) ? <UnavailableNote info={news.data} /> : news.data && 'data' in news.data && (
            news.data.data.length ? news.data.data.slice(0, 15).map((cl) => <ClusterCard key={cl.id} cl={cl} />) : <Text style={{ color: c.textDim }}>Inga nyheter om matchen i anslutna källor.</Text>
          )
        )}

        {tab === 'post' && (
          post.isPending ? <Loading /> : unavailable(post.data) ? <UnavailableNote info={post.data} /> : dataOf(post.data) && (() => {
            const a = dataOf(post.data)!;
            return (
              <>
                <Card style={{ padding: space(4), gap: space(2) }}>
                  <SectionHeader title="Vad avgjorde matchen" icon="flag" />
                  {a.findings.length ? a.findings.map((x) => <Text key={x} style={{ color: c.text, lineHeight: 21 }}>• {x}</Text>) : <Text style={{ color: c.textDim }}>För lite matchdata för en eftermatchanalys.</Text>}
                </Card>
                {a.keyStats.length > 0 && (
                  <Card style={{ padding: space(4), gap: space(4) }}>
                    {a.keyStats.map((k) => <CompareBar key={k.key} label={STAT_LABEL[k.key] ?? k.key} home={k.home} away={k.away} format={(v) => (k.key === 'possession' || k.key === 'passAccuracy' ? `${v}%` : k.key === 'xg' ? v.toFixed(2) : String(v))} />)}
                  </Card>
                )}
                {a.ratings?.manOfTheMatch && <Card style={{ padding: space(4) }}><Text style={{ color: c.text }}>Bäst enligt appens betyg: <Text style={{ fontWeight: '700' }}>{a.ratings.manOfTheMatch.name}</Text> ({a.ratings.manOfTheMatch.rating.toFixed(1)})</Text></Card>}
                {a.ratingsUnavailable && <UnavailableNote compact info={a.ratingsUnavailable} />}
                {a.missing.length > 0 && <UnavailableNote compact info={`Saknas i källan: ${a.missing.map((m) => capabilityText(m as Capability)).join(' ')}`} />}
                <Pressable onPress={() => router.push({ pathname: '/ai', params: { fixtureId: f.id, title: `${f.home.name} – ${f.away.name}` } })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                  <Ionicons name="sparkles" size={16} color={c.accent} />
                  <Text style={[font.small, { color: c.accent }]}>Fråga AI varför matchen slutade så</Text>
                </Pressable>
              </>
            );
          })()
        )}

        {tab === 'impact' && (
          impact.isPending ? <Loading /> : unavailable(impact.data) ? <UnavailableNote info={impact.data} /> : dataOf(impact.data) ? (
            <>
              <Card style={{ padding: space(4), gap: space(2) }}>
                <SectionHeader title={f.status === 'scheduled' ? 'Tabell före matchen' : 'Tabell med matchens resultat'} />
                {dataOf(impact.data)!.delta.filter((d) => d.teamId === f.home.id || d.teamId === f.away.id).map((d) => (
                  <Text key={d.teamId} style={{ color: c.textDim }}>
                    {d.teamId === f.home.id ? f.home.name : f.away.name}: plats {d.from} → {d.to} (+{d.pointsDelta} p)
                  </Text>
                ))}
                <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{dataOf(impact.data)!.note}</Text>
              </Card>
              <Card><StandingsTable rows={dataOf(impact.data)!.after.rows} highlight={[f.home.id, f.away.id]} compact /></Card>
            </>
          ) : null
        )}

        {tab === 'analysis' && (
          <>
            {pred.isPending ? <Loading label="Beräknar…" /> : unavailable(pred.data) ? <UnavailableNote info={pred.data} /> : p && (
              <>
                {p.prediction ? (
                  <Card style={{ padding: space(4), gap: space(4) }}>
                    <SectionHeader title={upcoming ? 'Statistisk prognos' : 'Modellens bedömning före matchen'} icon="telescope" />
                    <ProbabilityBar home={p.prediction.probabilities.home} draw={p.prediction.probabilities.draw} away={p.prediction.probabilities.away} labels={[f.home.shortName ?? f.home.name, 'Oavgjort', f.away.shortName ?? f.away.name]} />
                    <View style={{ flexDirection: 'row', gap: space(2), flexWrap: 'wrap' }}>
                      <StatTile label="Förväntade mål" value={`${p.prediction.expectedGoals.home} – ${p.prediction.expectedGoals.away}`} />
                      <StatTile label="Över 2,5 mål" value={pct(p.prediction.over25)} />
                      <StatTile label="Båda gör mål" value={pct(p.prediction.btts)} />
                    </View>
                    <Text style={[font.small, { color: c.textDim }]}>Troligaste resultat: {p.prediction.topScores.slice(0, 3).map((s) => `${s.home}–${s.away} (${pct(s.p)})`).join(', ')}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                      <Ionicons name="shield-checkmark" size={14} color={p.prediction.confidence === 'low' ? c.warning : c.win} />
                      <Text style={[font.tiny, { color: c.textDim }]}>Säkerhet i underlaget: {p.prediction.confidence === 'high' ? 'hög' : p.prediction.confidence === 'medium' ? 'medel' : 'låg'}</Text>
                    </View>
                    {p.prediction.notes.map((n) => <Text key={n} style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>• {n}</Text>)}
                  </Card>
                ) : <UnavailableNote info={p.reason ?? 'Ingen prognos tillgänglig.'} />}
                {p.validation && (
                  <Card style={{ padding: space(4), gap: space(2) }}>
                    <SectionHeader title="Modellvalidering" icon="analytics" />
                    <Text style={{ color: c.textDim, lineHeight: 20 }}>
                      Testad på {p.validation.matches} tidigare matcher utan att se resultatet i förväg. Ranked Probability Score {p.validation.model.rps.toFixed(3)} mot {p.validation.baseline.rps.toFixed(3)} för en naiv baslinje (lägre är bättre). Rätt utfall {pct(p.validation.model.accuracy)}.
                    </Text>
                    <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{p.validation.criteria} Prognoser är aldrig garantier.</Text>
                  </Card>
                )}
                <Card style={{ padding: space(4), gap: space(3) }}>
                  <SectionHeader title="Inbördes möten" />
                  <Text style={{ color: c.textDim }}>{f.home.shortName ?? f.home.name} {p.h2h.aWins} V · {p.h2h.draws} O · {p.h2h.bWins} V {f.away.shortName ?? f.away.name} ({p.h2h.games.length} matcher i underlaget)</Text>
                  <SectionHeader title="Hemma / borta" />
                  <Text style={{ color: c.textDim }}>{f.home.shortName ?? f.home.name} hemma: {p.form.home.home.points} p på {p.form.home.home.played} matcher ({p.form.home.home.goalsFor}–{p.form.home.home.goalsAgainst})</Text>
                  <Text style={{ color: c.textDim }}>{f.away.shortName ?? f.away.name} borta: {p.form.away.away.points} p på {p.form.away.away.played} matcher ({p.form.away.away.goalsFor}–{p.form.away.away.goalsAgainst})</Text>
                </Card>
              </>
            )}
          </>
        )}

        {tab === 'tactical' && (
          <>
            <Card style={{ padding: space(4), gap: space(2) }}>
              <SectionHeader title="Taktisk analys" icon="git-network" />
              {md.lineups?.length ? <Text style={{ color: c.textDim }}>Formationer: {md.lineups.map((l) => `${l.teamId === f.home.id ? f.home.shortName ?? f.home.name : f.away.shortName ?? f.away.name} ${l.formation ?? '?'}`).join(' · ')}</Text> : null}
              <UnavailableNote compact info="Heatmaps, skottkartor, passningskartor och pressingdata kräver händelsedata med koordinater (t.ex. Stats Perform/Opta eller Sportmonks premium). Den anslutna källan levererar inte detta, så inga kartor visas." />
              <Pressable onPress={() => router.push({ pathname: '/ai', params: { fixtureId: f.id, title: `${f.home.name} – ${f.away.name}` } })} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: space(1) }}>
                <Ionicons name="sparkles" size={16} color={c.accent} />
                <Text style={[font.small, { color: c.accent }]}>Låt AI förklara lagens taktiska beteenden utifrån tillgänglig data</Text>
              </Pressable>
            </Card>
          </>
        )}

        {tab === 'comments' && <UnavailableNote info="Livekommentarer kräver en licensierad kommentarskälla. Ingen sådan är ansluten, så funktionen är avstängd i stället för att visa genererad text som om den vore riktig." />}

        <SourceTag source={unavailable(q.data) ? undefined : q.data?.source} />
        {sources.data && !unavailable(q.data) && q.data?.source.live && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{sources.data.football.find((s) => !unavailable(q.data) && s.id === q.data?.source.provider)?.attribution}</Text>}
      </Screen>
    </>
  );
}
