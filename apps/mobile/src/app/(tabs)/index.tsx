import { Ionicons } from '@expo/vector-icons';
import { COMPETITIONS, type Fixture } from '@ufa/core';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { BirthdaysSection, BriefingSection, FormSection, InjuriesSection, TransfersSection, TvTodaySection, WeekStatsSection } from '@/components/home';
import { MatchCard, FixtureList } from '@/components/match';
import { Card, Crest, Divider, Loading, Pill, Screen, SectionHeader, SourceTag, UnavailableNote } from '@/components/ui';
import { dataOf, unavailable, useFixtures, useLive, useNews, useSources } from '@/lib/api';
import { addDays, isFinished, isLive, isoDate, relativeTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { type HomeSection, usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';
import * as WebBrowser from 'expo-web-browser';

const popularity = new Map(COMPETITIONS.map((c) => [c.id, c.popularity]));

/** "Största matcherna": rangordnas efter tävlingens popularitet, live-status och om användaren följer lagen. */
function bigMatches(fixtures: Fixture[], followed: Set<string>): Fixture[] {
  const score = (f: Fixture) => (popularity.get(f.competition.id) ?? 30) + (isLive(f.status) ? 40 : 0) + (followed.has(f.home.id) || followed.has(f.away.id) ? 60 : 0);
  return [...fixtures].filter((f) => f.status !== 'cancelled' && f.status !== 'postponed').sort((a, b) => score(b) - score(a)).slice(0, 8);
}

export default function Home() {
  const { c } = useTheme();
  const t = useT();
  const qc = useQueryClient();
  const prefs = usePrefs();
  const today = isoDate(new Date());
  const live = useLive();
  const todayQ = useFixtures(today, true);
  const yesterday = useFixtures(isoDate(addDays(new Date(), -1)));
  const tomorrow = useFixtures(isoDate(addDays(new Date(), 1)));
  const sources = useSources();
  const followedIds = useMemo(() => new Set([...prefs.teams.map((x) => x.id), ...prefs.competitions.map((x) => x.id)]), [prefs.teams, prefs.competitions]);
  const news = useNews(prefs.teams.map((x) => x.id), []);

  const todayFx = dataOf(todayQ.data) ?? [];
  const liveFx = dataOf(live.data) ?? todayFx.filter((f) => isLive(f.status));
  const relevant = (f: Fixture) => followedIds.has(f.home.id) || followedIds.has(f.away.id) || followedIds.has(f.competition.id);
  const allKnown = [...(dataOf(yesterday.data) ?? []), ...todayFx, ...(dataOf(tomorrow.data) ?? [])];
  const favFx = allKnown.filter((f) => prefs.teams.some((tm) => tm.id === f.home.id || tm.id === f.away.id));
  const results = (dataOf(yesterday.data) ?? []).concat(todayFx).filter((f) => isFinished(f.status) && relevant(f)).slice(-10).reverse();
  const upcoming = (dataOf(tomorrow.data) ?? []).filter(relevant).slice(0, 10);
  const refreshing = live.isRefetching || todayQ.isRefetching;
  const onRefresh = () => void qc.invalidateQueries();

  const { width } = useWindowDimensions();
  const sections: Record<HomeSection, () => React.ReactNode> = {
    briefing: () => <BriefingSection />,
    tv: () => <TvTodaySection />,
    injuries: () => <InjuriesSection />,
    transfers: () => <TransfersSection />,
    birthdays: () => <BirthdaysSection />,
    form: () => <FormSection />,
    weekStats: () => <WeekStatsSection width={Math.min(width, 720)} />,
    live: () => (
      <View style={{ gap: space(3) }} key="live">
        <SectionHeader title={t('liveNow')} icon="radio" action={liveFx.length ? `${liveFx.length} ${t('matches').toLowerCase()}` : undefined} onAction={() => router.push('/matches')} />
        {unavailable(live.data) && liveFx.length === 0 ? (
          <UnavailableNote info={live.data} compact />
        ) : liveFx.length === 0 ? (
          <Text style={{ color: c.textDim }}>Inga matcher pågår just nu.</Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(3) }}>
            {bigMatches(liveFx, followedIds).map((f) => <MatchCard key={f.id} f={f} />)}
          </ScrollView>
        )}
      </View>
    ),
    favorites: () => (
      <View style={{ gap: space(3) }} key="fav">
        <SectionHeader title={t('favorites')} icon="star" action={prefs.teams.length ? undefined : 'Hitta lag'} onAction={() => router.push('/favorites')} />
        {prefs.teams.length === 0 ? (
          <Card style={{ padding: space(4), gap: space(3) }}>
            <Text style={{ color: c.textDim }}>Följ dina lag för en personlig startsida, egna notiser och nyheter.</Text>
            <View style={{ flexDirection: 'row' }}><Pill label="Sök lag" icon="search" active onPress={() => router.push('/search')} /></View>
          </Card>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(3) }}>
              {prefs.teams.map((tm) => (
                <Pressable key={tm.id} onPress={() => router.push({ pathname: '/team/[id]', params: { id: tm.id } })} style={{ alignItems: 'center', gap: space(1.5), width: 72 }}>
                  <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.border }}>
                    <Crest uri={tm.image} name={tm.name} size={34} />
                  </View>
                  <Text numberOfLines={1} style={[font.tiny, { color: c.text }]}>{tm.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {favFx.length > 0 && <FixtureList fixtures={favFx} />}
          </>
        )}
      </View>
    ),
    bigMatches: () => {
      const big = bigMatches(todayFx.length ? todayFx : dataOf(tomorrow.data) ?? [], followedIds);
      if (!big.length) return null;
      return (
        <View style={{ gap: space(3) }} key="big">
          <SectionHeader title={t('bigMatches')} icon="flame" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(3) }}>
            {big.map((f) => <MatchCard key={f.id} f={f} />)}
          </ScrollView>
        </View>
      );
    },
    today: () => (
      <View style={{ gap: space(3) }} key="today">
        <SectionHeader title={t('today')} icon="calendar" action="Alla" onAction={() => router.push('/matches')} />
        {todayQ.isPending ? <Loading /> : unavailable(todayQ.data) ? <UnavailableNote info={todayQ.data} /> : <FixtureList fixtures={todayFx.filter(relevant).length ? todayFx.filter(relevant) : todayFx.slice(0, 12)} emptyText="Inga matcher idag i täckta tävlingar." />}
        {!unavailable(todayQ.data) && <SourceTag source={todayQ.data?.source} />}
      </View>
    ),
    upcoming: () => (upcoming.length ? <View style={{ gap: space(3) }} key="up"><SectionHeader title={t('upcoming')} icon="time" /><FixtureList fixtures={upcoming} /></View> : null),
    results: () => (results.length ? <View style={{ gap: space(3) }} key="res"><SectionHeader title={t('results')} icon="checkmark-done" /><FixtureList fixtures={results} /></View> : null),
    ai: () => (
      <Card key="ai" onPress={() => router.push('/ai')} style={{ padding: space(4), gap: space(2), backgroundColor: c.cardAlt }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <Ionicons name="sparkles" size={18} color={c.accent} />
          <Text style={[font.h3, { color: c.text }]}>{t('aiInsights')}</Text>
        </View>
        <Text style={{ color: c.textDim }}>
          {sources.data?.ai ? 'Fråga AI-analytikern om matcher, form, xG och taktik – svaren bygger på data från källan, med fakta och tolkningar åtskilda.' : 'AI-analytikern aktiveras när servern har en Anthropic API-nyckel.'}
        </Text>
      </Card>
    ),
    news: () => {
      const items = dataOf(news.data)?.slice(0, 5);
      return (
        <View style={{ gap: space(3) }} key="news">
          <SectionHeader title={t('news')} icon="newspaper" action="Fler" onAction={() => router.push('/news')} />
          {unavailable(news.data) ? <UnavailableNote info={news.data} compact /> : (
            <Card>
              {items?.map((n, i) => (
                <View key={n.id}>
                  {i > 0 && <Divider />}
                  <Pressable onPress={() => void WebBrowser.openBrowserAsync(n.url)} style={{ padding: space(4), gap: 4 }}>
                    <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{n.title}</Text>
                    <Text style={[font.tiny, { color: c.textFaint }]}>{n.source} · {relativeTime(n.publishedAt, prefs.language)}</Text>
                  </Pressable>
                </View>
              ))}
            </Card>
          )}
        </View>
      );
    },
    leagues: () => (
      <View style={{ gap: space(3) }} key="leagues">
        <SectionHeader title={t('popularLeagues')} icon="trophy" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
          {COMPETITIONS.filter((x) => x.popularity >= 75).sort((a, b) => b.popularity - a.popularity).map((comp) => (
            <Pressable key={comp.id} onPress={() => router.push({ pathname: '/league/[id]', params: { id: comp.id } })} style={{ paddingHorizontal: space(3.5), paddingVertical: space(2.5), borderRadius: radius.md, backgroundColor: c.card, borderWidth: 1, borderColor: c.border }}>
              <Text style={[font.small, { color: c.text }]}>{comp.name}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    ),
  };

  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
      {prefs.homeSections.filter((s) => s.visible).map((s) => <View key={s.id}>{sections[s.id]()}</View>)}
      <Pressable onPress={() => router.push('/settings')} style={{ alignSelf: 'center', flexDirection: 'row', gap: 6, alignItems: 'center', padding: space(2) }}>
        <Ionicons name="options-outline" size={14} color={c.textFaint} />
        <Text style={[font.small, { color: c.textFaint }]}>Anpassa startsidan</Text>
      </Pressable>
    </Screen>
  );
}
