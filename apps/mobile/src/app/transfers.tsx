import type { NewsItem, Transfer } from '@ufa/core';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Badge, SourceLine, TestDataBadge } from '@/components/feature';
import { Card, Divider, Loading, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { useTransferRadar } from '@/lib/api';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

/** Transfer Radar: genomförda övergångar, officiella besked, uppgifter och rykten – alltid åtskilda. */
export default function Transfers() {
  const { c } = useTheme();
  const teams = usePrefs((s) => s.teams);
  const radar = useTransferRadar(teams.map((x) => x.id).slice(0, 20));
  const r = radar.data?.radar;
  const tRow = (t: Transfer) => (
    <Pressable onPress={() => router.push({ pathname: '/player/[id]', params: { id: t.player.id } })} style={{ padding: space(4), gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: space(2) }}><Badge label="Genomförd" color={c.win} icon="checkmark" /><TestDataBadge show={t.source.kind === 'demo'} /></View>
      <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{t.player.name}</Text>
      <Text style={{ color: c.textDim }}>{t.from?.name ?? '?'} → {t.to?.name ?? '?'}{t.type ? ` · ${t.type}` : ''}{t.date ? ` · ${t.date}` : ''}</Text>
      <SourceLine name={t.source.name} kind={t.source.kind} url={t.source.url} at={t.source.fetchedAt} />
    </Pressable>
  );
  const nRow = (n: NewsItem, label: string, color: string) => (
    <Pressable onPress={() => void WebBrowser.openBrowserAsync(n.url)} style={{ padding: space(4), gap: 4 }}>
      <Badge label={label} color={color} />
      <Text style={[font.body, { color: c.text }]}>{n.title}</Text>
      {n.statusReason && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{n.statusReason}</Text>}
      <SourceLine name={n.source} kind={n.sourceKind} url={n.url} at={n.publishedAt} />
    </Pressable>
  );
  const section = <T,>(title: string, items: T[] | undefined, render: (x: T) => React.ReactNode, key: (x: T) => string, empty: string) => (
    <View style={{ gap: space(3) }}>
      <SectionHeader title={`${title} (${items?.length ?? 0})`} />
      {items?.length ? <Card>{items.slice(0, 30).map((x, i) => <View key={key(x)}>{i > 0 && <Divider />}{render(x)}</View>)}</Card> : <Text style={{ color: c.textDim }}>{empty}</Text>}
    </View>
  );
  return (
    <Screen onRefresh={() => void radar.refetch()} refreshing={radar.isRefetching}>
      {teams.length === 0 && <UnavailableNote compact info="Följ lag för att se deras genomförda övergångar. Nyheter om övergångar visas för alla lag." />}
      {radar.isPending ? <Loading /> : (
        <>
          {section('Genomförda övergångar', r?.confirmed, tRow, (t) => t.id, 'Inga genomförda övergångar i anslutna data.')}
          {section('Officiella besked', r?.official, (n) => nRow(n, 'Officiellt', c.win), (n) => n.id, 'Inga officiella besked.')}
          {section('Uppgifter i media', r?.reports, (n) => nRow(n, 'Uppgift – ej bekräftad', c.away), (n) => n.id, 'Inga uppgifter.')}
          {section('Rykten', r?.rumours, (n) => nRow(n, 'Rykte', c.warning), (n) => n.id, 'Inga rykten.')}
          {!radar.data?.newsConfigured && <UnavailableNote compact info="Inga licensierade nyhetskällor är anslutna – officiella besked, uppgifter och rykten visas därför inte." />}
          {radar.data?.unavailable.slice(0, 3).map((u) => <UnavailableNote key={u.team} compact info={u.message} />)}
        </>
      )}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Ett rykte blir aldrig en genomförd övergång i appen – bara datakällans övergångslista eller officiella besked räknas som bekräftade.</Text>
    </Screen>
  );
}
