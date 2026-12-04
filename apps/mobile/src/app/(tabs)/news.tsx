import { Ionicons } from '@expo/vector-icons';
import type { NewsCategory } from '@ufa/core';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Card, Loading, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { dataOf, unavailable, useNews, useVideos } from '@/lib/api';
import { relativeTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';

const CATS: Array<[NewsCategory | 'for-you', string]> = [
  ['for-you', 'För dig'], ['transfers', 'Transfers'], ['swedish', 'Svenskt'], ['allsvenskan', 'Allsvenskan'], ['premier-league', 'Premier League'],
  ['champions-league', 'Champions League'], ['international', 'Internationellt'], ['womens', 'Dam'], ['managers', 'Tränarbyten'], ['injuries', 'Skador'], ['clubs', 'Klubbnyheter'],
];

export default function News() {
  const { c } = useTheme();
  const t = useT();
  const lang = usePrefs((s) => s.language);
  const teams = usePrefs((s) => s.teams);
  const comps = usePrefs((s) => s.competitions);
  const [cat, setCat] = useState<NewsCategory | 'for-you'>('for-you');
  const tags = cat === 'for-you' ? [...teams.map((x) => x.id), ...comps.map((x) => x.id)] : [];
  const news = useNews(tags, cat === 'for-you' ? [] : [cat]);
  const videos = useVideos(teams.map((x) => x.name));
  const items = dataOf(news.data) ?? [];
  const vids = dataOf(videos.data) ?? [];
  return (
    <Screen onRefresh={() => void news.refetch()} refreshing={news.isRefetching}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
        {CATS.map(([id, l]) => <Pill key={id} label={l} active={cat === id} onPress={() => setCat(id)} />)}
      </ScrollView>
      {news.isPending ? <Loading /> : unavailable(news.data) ? <UnavailableNote info={news.data} /> : items.length === 0 ? (
        <Text style={{ color: c.textDim }}>Inga nyheter i den här kategorin just nu.</Text>
      ) : (
        items.map((n, i) => (
          <Card key={n.id} onPress={() => void WebBrowser.openBrowserAsync(n.url)}>
            {i === 0 && n.image && <Image source={{ uri: n.image }} style={{ width: '100%', aspectRatio: 16 / 9 }} contentFit="cover" />}
            <View style={{ padding: space(4), gap: space(2), flexDirection: i === 0 ? 'column' : 'row' }}>
              <View style={{ flex: 1, gap: space(1.5) }}>
                <Text style={[i === 0 ? font.h2 : font.h3, { color: c.text }]}>{n.title}</Text>
                {n.summary && <Text numberOfLines={3} style={[font.small, { color: c.textDim, fontWeight: '400', lineHeight: 19 }]}>{n.summary}</Text>}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[font.tiny, { color: c.accent }]}>{n.source}</Text>
                  <Text style={[font.tiny, { color: c.textFaint }]}>· {relativeTime(n.publishedAt, lang)}</Text>
                  <Ionicons name="open-outline" size={12} color={c.textFaint} />
                </View>
              </View>
              {i > 0 && n.image && <Image source={{ uri: n.image }} style={{ width: 84, height: 84, borderRadius: radius.md }} contentFit="cover" />}
            </View>
          </Card>
        ))
      )}
      <SectionHeader title={t('highlights')} icon="play-circle" />
      {unavailable(videos.data) ? <UnavailableNote info={videos.data} compact /> : vids.length === 0 ? <Text style={{ color: c.textDim }}>Inga höjdpunkter just nu.</Text> : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(3) }}>
          {vids.slice(0, 12).map((v) => (
            <Pressable key={v.id} onPress={() => void WebBrowser.openBrowserAsync(v.embedUrl)} style={{ width: 220, gap: space(2) }}>
              <View>
                {v.thumbnail && <Image source={{ uri: v.thumbnail }} style={{ width: 220, height: 124, borderRadius: radius.md }} contentFit="cover" />}
                <Ionicons name="play-circle" size={40} color="#fff" style={{ position: 'absolute', top: 42, left: 90 }} />
              </View>
              <Text numberOfLines={2} style={[font.small, { color: c.text }]}>{v.title}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Nyheter visas som rubrik och kort utdrag med länk till originalkällan. Videor visas endast som officiella inbäddningar.</Text>
    </Screen>
  );
}
