import { Ionicons } from '@expo/vector-icons';
import type { NewsCategory } from '@ufa/core';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { ClusterCard, Field } from '@/components/feature';
import { Loading, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { api, dataOf, unavailable, useClusters, useVideos } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';

const CATS: Array<[NewsCategory | 'for-you', string]> = [
  ['for-you', 'För dig'], ['transfers', 'Transfers'], ['swedish', 'Svenskt'], ['allsvenskan', 'Allsvenskan'], ['premier-league', 'Premier League'],
  ['champions-league', 'Champions League'], ['international', 'Internationellt'], ['womens', 'Dam'], ['managers', 'Tränarbyten'], ['injuries', 'Skador'], ['clubs', 'Klubbnyheter'],
];

type StatusF = '' | 'confirmed' | 'report' | 'rumour';

/**
 * Nyhetscentral: artiklar från licensierade källor, grupperade per händelse, med status
 * (bekräftat/uppgift/rykte), källor och tid. Filtrera på klubb, spelare, liga, land och ämne.
 */
export default function News() {
  const { c } = useTheme();
  const t = useT();
  const teams = usePrefs((s) => s.teams);
  const players = usePrefs((s) => s.players);
  const comps = usePrefs((s) => s.competitions);
  const countries = usePrefs((s) => s.countries);
  const [cat, setCat] = useState<NewsCategory | 'for-you'>('for-you');
  const [entity, setEntity] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusF>('');
  const [source, setSource] = useState('');
  const [text, setText] = useState('');
  const q = useDebounced(text, 300);
  const follow = [...teams, ...players, ...comps].map((x) => x.id);
  const countryCats = countries.map((x) => (x.id === 'Sverige' ? 'swedish' : 'international'));
  const params = {
    tags: entity ?? (cat === 'for-you' && follow.length ? follow.join(',') : undefined),
    categories: cat !== 'for-you' ? cat : !follow.length && countryCats.length ? [...new Set(countryCats)].join(',') : undefined,
    statuses: status || undefined,
    sources: source || undefined,
    q: q.trim() || undefined,
    follow: follow.join(',') || undefined,
  };
  const clusters = useClusters(params);
  const srcs = useQuery({ queryKey: ['newsSources'], queryFn: api.newsSources, staleTime: 60 * 60_000 });
  const videos = useVideos(teams.map((x) => x.name));
  const items = dataOf(clusters.data) ?? [];
  const vids = dataOf(videos.data) ?? [];
  const entities = [...teams.map((x) => ({ ...x, k: 'Klubb' })), ...players.map((x) => ({ ...x, k: 'Spelare' })), ...comps.map((x) => ({ ...x, k: 'Liga' }))];
  return (
    <Screen onRefresh={() => void clusters.refetch()} refreshing={clusters.isRefetching}>
      <Field value={text} onChange={setText} placeholder="Sök i nyheter" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
        {CATS.map(([id, l]) => <Pill key={id} label={l} active={cat === id && !entity} onPress={() => { setCat(id); setEntity(null); }} />)}
      </ScrollView>
      {entities.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
          {entities.map((e) => <Pill key={e.id} label={e.name} icon="star" active={entity === e.id} onPress={() => setEntity(entity === e.id ? null : e.id)} />)}
        </ScrollView>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
        {([['', 'Alla statusar'], ['confirmed', 'Bekräftat'], ['report', 'Uppgifter'], ['rumour', 'Rykten']] as Array<[StatusF, string]>).map(([id, l]) => <Pill key={id || 'all'} label={l} active={status === id} onPress={() => setStatus(id)} />)}
        {(srcs.data?.sources.length ?? 0) > 1 && <Pill label="Alla källor" active={!source} onPress={() => setSource('')} />}
        {(srcs.data?.sources.length ?? 0) > 1 && srcs.data!.sources.map((s) => <Pill key={s.name} label={s.name} active={source === s.name} onPress={() => setSource(s.name)} />)}
      </ScrollView>
      {clusters.isPending ? <Loading /> : unavailable(clusters.data) ? <UnavailableNote info={clusters.data} /> : items.length === 0 ? (
        <Text style={{ color: c.textDim }}>Inga nyheter matchar filtren just nu.</Text>
      ) : items.map((cl) => <ClusterCard key={cl.id} cl={cl} />)}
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
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Nyheter kommer bara från licensierade flöden och visas som rubrik och kort utdrag med länk till originalkällan – aldrig hela artiklar. Artiklar om samma händelse grupperas. Status är en automatisk bedömning: officiell källa = bekräftat, ryktesformuleringar = rykte, annars uppgift. Videor visas endast som officiella inbäddningar.</Text>
    </Screen>
  );
}
