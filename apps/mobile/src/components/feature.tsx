import { Ionicons } from '@expo/vector-icons';
import { AVAILABILITY_LABELS, type AvailabilityRecord, type Broadcast, type NewsCluster, type NewsStatus, type TimelineItem, type TvGuideEntry } from '@ufa/core';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { openMatch } from '@/components/match';
import { Avatar, Card, Crest, Divider } from '@/components/ui';
import { addDays, dayLabel, isoDate, relativeTime } from '@/lib/format';
import { stripScore, useSpoiler } from '@/lib/spoiler';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';

/** Allt som kommer från testdataleverantören märks tydligt – det får aldrig förväxlas med riktiga data. */
export const isDemo = (id?: string, provider?: string) => provider === 'demo' || !!id?.startsWith('demo:');

export function TestDataBadge({ show = true }: { show?: boolean }) {
  if (!show) return null;
  return (
    <View accessibilityLabel="Testdata" style={{ alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: '#7C3AED' }}>
      <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 }}>TESTDATA</Text>
    </View>
  );
}

export function Badge({ label, color, icon }: { label: string; color: string; icon?: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.pill, borderWidth: 1, borderColor: color }}>
      {icon && <Ionicons name={icon} size={11} color={color} />}
      <Text style={{ color, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

const NEWS_STATUS: Record<NewsStatus, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  confirmed: { label: 'Bekräftat', icon: 'checkmark-circle' },
  report: { label: 'Uppgift i media', icon: 'document-text-outline' },
  rumour: { label: 'Rykte', icon: 'chatbubbles-outline' },
};

export function NewsStatusBadge({ status }: { status?: NewsStatus }) {
  const { c } = useTheme();
  if (!status) return null;
  const s = NEWS_STATUS[status];
  return <Badge label={s.label} icon={s.icon} color={status === 'confirmed' ? c.win : status === 'rumour' ? c.warning : c.away} />;
}

export function AvailabilityBadge({ status }: { status: AvailabilityRecord['status'] }) {
  const { c } = useTheme();
  const color = status === 'injured' ? c.loss : status === 'suspended' ? c.live : status === 'reported' || status === 'doubtful' ? c.warning : c.win;
  return <Badge label={AVAILABILITY_LABELS[status]} color={color} />;
}

const SOURCE_KIND: Record<string, string> = { provider: 'datakälla', official: 'officiell', media: 'media', derived: 'härlett ur trupp', demo: 'testdata', epg: 'tablå', 'rights-holder': 'rättighetsinnehavare', editorial: 'redaktionellt verifierad' };

export function AvailabilityRow({ r, showTeam }: { r: AvailabilityRecord; showTeam?: boolean }) {
  const { c } = useTheme();
  const lang = usePrefs((s) => s.language);
  return (
    <Pressable onPress={() => !r.player.id.startsWith('news:') && router.push({ pathname: '/player/[id]', params: { id: r.player.id } })} style={{ flexDirection: 'row', gap: space(3), padding: space(4), alignItems: 'flex-start' }}>
      <Avatar uri={r.player.photo} name={r.player.name} size={36} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), flexWrap: 'wrap' }}>
          <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{r.player.name}</Text>
          <AvailabilityBadge status={r.status} />
          <TestDataBadge show={r.source.kind === 'demo'} />
        </View>
        {showTeam && r.team && <Text style={[font.small, { color: c.textDim }]}>{r.team.name}</Text>}
        {(r.type || r.reason) && <Text style={[font.small, { color: c.textDim, fontWeight: '400' }]}>{[r.type, r.reason].filter(Boolean).join(' · ')}</Text>}
        {r.expectedReturn && <Text style={[font.small, { color: c.textDim, fontWeight: '400' }]}>Väntas tillbaka: {r.expectedReturn}</Text>}
        {r.fixture && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Gäller match {r.fixture.kickoff.slice(0, 10)}{r.fixture.opponent ? ` mot ${r.fixture.opponent}` : ''}</Text>}
        <SourceLine name={r.source.name} kind={r.source.kind} url={r.source.url} at={r.updatedAt} lang={lang} />
      </View>
    </Pressable>
  );
}

export function SourceLine({ name, kind, url, at, lang = 'sv' }: { name: string; kind?: string; url?: string; at?: string; lang?: 'sv' | 'en' }) {
  const { c } = useTheme();
  const text = `Källa: ${name}${kind ? ` (${SOURCE_KIND[kind] ?? kind})` : ''}${at ? ` · ${relativeTime(at, lang)}` : ''}`;
  if (!url) return <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{text}</Text>;
  return (
    <Pressable onPress={() => void WebBrowser.openBrowserAsync(url)} accessibilityRole="link">
      <Text style={[font.tiny, { color: c.accent, fontWeight: '600' }]}>{text} ↗</Text>
    </Pressable>
  );
}

const sthlm = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' }) : undefined);

const ACCESS: Record<string, string> = { free: 'Gratis', subscription: 'Abonnemang', unknown: 'Tillgång ej verifierad' };

export function BroadcastBlock({ b }: { b: Broadcast }) {
  const { c } = useTheme();
  const times = [
    b.studioStart && `Studio ${sthlm(b.studioStart)}`,
    b.broadcastStart && `Sändning ${sthlm(b.broadcastStart)}`,
    b.kickoff && `Avspark ${sthlm(b.kickoff)}`,
  ].filter(Boolean);
  const people = [
    b.commentators?.length && `Kommentator: ${b.commentators.join(', ')}`,
    b.presenters?.length && `Programledare: ${b.presenters.join(', ')}`,
    b.experts?.length && `Expert: ${b.experts.join(', ')}`,
  ].filter(Boolean) as string[];
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), flexWrap: 'wrap' }}>
        <Ionicons name={b.channel.kind === 'streaming' ? 'play-circle' : 'tv'} size={16} color={c.accent} />
        <Text style={[font.h3, { color: c.text }]}>{b.channel.name}</Text>
        <Badge label={b.status === 'confirmed' ? 'Bekräftad' : 'Ej bekräftad'} color={b.status === 'confirmed' ? c.win : c.warning} icon={b.status === 'confirmed' ? 'checkmark' : 'help'} />
        {b.channel.access !== 'unknown' && <Badge label={ACCESS[b.channel.access]!} color={c.textDim} />}
        <TestDataBadge show={b.source.kind === 'demo'} />
      </View>
      {times.length > 0 && <Text style={[font.small, { color: c.textDim }]}>{times.join(' · ')}</Text>}
      {people.map((p) => <Text key={p} style={[font.small, { color: c.textDim, fontWeight: '400' }]}>{p}</Text>)}
      {b.channel.access === 'unknown' && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Om sändningen är gratis eller kräver abonnemang är inte verifierat.</Text>}
      {b.url && (
        <Pressable onPress={() => void WebBrowser.openBrowserAsync(b.url!)} accessibilityRole="link" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text style={[font.small, { color: c.accent }]}>Till sändningen</Text>
          <Ionicons name="open-outline" size={13} color={c.accent} />
        </Pressable>
      )}
      <SourceLine name={b.source.name} kind={b.source.kind} url={b.source.url} at={b.source.fetchedAt} />
    </View>
  );
}

export function TvEntryCard({ e }: { e: TvGuideEntry }) {
  const { c } = useTheme();
  const f = e.fixture;
  return (
    <Card style={{ padding: space(4), gap: space(3) }}>
      <Pressable onPress={() => openMatch(f.id)} style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <Text style={[font.small, { color: c.textFaint }]}>{sthlm(f.kickoff)} · {f.competition.name}</Text>
          <TestDataBadge show={isDemo(f.id)} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
          <Crest uri={f.home.logo} name={f.home.name} size={20} />
          <Text style={[font.h3, { color: c.text, flexShrink: 1 }]}>{f.home.name} – {f.away.name}</Text>
          <Crest uri={f.away.logo} name={f.away.name} size={20} />
        </View>
      </Pressable>
      {e.broadcasts.length === 0 ? (
        <Text style={[font.small, { color: c.textDim }]}>Sändning okänd – ingen ansluten tablå anger att matchen visas.</Text>
      ) : e.broadcasts.map((b, i) => <View key={b.id} style={{ gap: space(3) }}>{i > 0 && <Divider />}<BroadcastBlock b={b} /></View>)}
    </Card>
  );
}

export function ClusterCard({ cl }: { cl: NewsCluster }) {
  const { c } = useTheme();
  const lang = usePrefs((s) => s.language);
  const demo = cl.items.some((i) => i.title.includes('[TESTDATA]') || i.source.toLowerCase().includes('testdata'));
  return (
    <Card onPress={() => router.push({ pathname: '/news/[id]', params: { id: cl.id } })} style={{ padding: space(4), gap: space(2) }}>
      <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center', flexWrap: 'wrap' }}>
        <NewsStatusBadge status={cl.status} />
        <TestDataBadge show={demo} />
        <Text style={[font.tiny, { color: c.textFaint }]}>{cl.sources.length > 1 ? `${cl.sources.length} källor` : cl.sources[0]} · uppdaterad {relativeTime(cl.updatedAt, lang)}</Text>
      </View>
      <Text style={[font.h3, { color: c.text }]}>{cl.headline}</Text>
      {cl.items[0]?.summary && <Text numberOfLines={3} style={[font.small, { color: c.textDim, fontWeight: '400', lineHeight: 19 }]}>{cl.items[0].summary}</Text>}
      {cl.items.length > 1 && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{cl.items.length} artiklar om samma händelse</Text>}
    </Card>
  );
}

const TL_ICON: Record<TimelineItem['kind'], keyof typeof Ionicons.glyphMap> = {
  result: 'checkmark-done', live: 'radio', upcoming: 'time-outline', news: 'newspaper-outline', injury: 'medkit-outline', transfer: 'swap-horizontal', birthday: 'gift-outline', tv: 'tv-outline',
};

export function TimelineRow({ it }: { it: TimelineItem }) {
  const { c } = useTheme();
  const lang = usePrefs((s) => s.language);
  const open = () => {
    if (!it.link) return;
    if (it.link.type === 'match') openMatch(it.link.id);
    else if (it.link.type === 'player') router.push({ pathname: '/player/[id]', params: { id: it.link.id } });
    else if (it.link.type === 'team') router.push({ pathname: '/team/[id]', params: { id: it.link.id } });
    else if (it.link.type === 'news') router.push({ pathname: '/news/[id]', params: { id: it.link.id } });
    else void WebBrowser.openBrowserAsync(it.link.id);
  };
  const demo = it.entityIds.some((x) => x.startsWith('demo:')) || it.source === 'demo';
  const { hidden } = useSpoiler((it.kind === 'result' || it.kind === 'live') && it.link?.type === 'match' ? { id: it.link.id } : undefined);
  return (
    <Pressable onPress={open} style={{ flexDirection: 'row', gap: space(3), paddingHorizontal: space(4), paddingVertical: space(3), alignItems: 'flex-start' }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: it.kind === 'live' ? c.live : c.cardAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={TL_ICON[it.kind]} size={15} color={it.kind === 'live' ? '#fff' : c.accent} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[font.body, { color: c.text }]}>{hidden ? stripScore(it.title) : it.title}</Text>
        {it.body && <Text style={[font.small, { color: c.textDim, fontWeight: '400' }]}>{it.body}</Text>}
        <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center', flexWrap: 'wrap' }}>
          {it.kind === 'news' && it.status && <NewsStatusBadge status={it.status as NewsStatus} />}
          {it.kind === 'injury' && it.status && <AvailabilityBadge status={it.status as AvailabilityRecord['status']} />}
          {it.kind === 'transfer' && it.status === 'rumour' && <Badge label="Rykte" color={c.warning} />}
          <TestDataBadge show={demo} />
          <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{Date.parse(it.at) > Date.now() + 60_000 ? `${dayLabel(it.at.slice(0, 10), lang)} ${sthlm(it.at)}` : relativeTime(it.at, lang)} · {it.source}</Text>
        </View>
      </View>
    </Pressable>
  );
}

export function DateStrip({ value, onChange, back = 3, forward = 7 }: { value: string; onChange: (d: string) => void; back?: number; forward?: number }) {
  const { c } = useTheme();
  const lang = usePrefs((s) => s.language);
  const days = Array.from({ length: back + forward + 1 }, (_, i) => isoDate(addDays(new Date(), i - back)));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2), paddingHorizontal: space(3), paddingVertical: space(2) }}>
      {days.map((d) => {
        const active = d === value;
        return (
          <Pressable key={d} onPress={() => onChange(d)} accessibilityRole="button" accessibilityState={{ selected: active }} style={{ paddingHorizontal: space(3), paddingVertical: space(2), borderRadius: radius.md, backgroundColor: active ? c.accent : c.card, alignItems: 'center', minWidth: 64 }}>
            <Text style={[font.small, { color: active ? c.accentText : c.text, fontWeight: '700' }]}>{dayLabel(d, lang)}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function MenuRow({ icon, title, sub, onPress, right }: { icon: keyof typeof Ionicons.glyphMap; title: string; sub?: string; onPress: () => void; right?: ReactNode }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space(3), paddingHorizontal: space(4), paddingVertical: space(3.5), opacity: pressed ? 0.7 : 1 })}>
      <View style={{ width: 34, height: 34, borderRadius: radius.sm, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={18} color={c.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{title}</Text>
        {sub && <Text style={[font.small, { color: c.textDim, fontWeight: '400' }]}>{sub}</Text>}
      </View>
      {right ?? <Ionicons name="chevron-forward" size={18} color={c.textFaint} />}
    </Pressable>
  );
}

/** Sökfält som används i flera skärmar. */
export function Field({ value, onChange, placeholder, icon = 'search' }: { value: string; onChange: (s: string) => void; placeholder: string; icon?: keyof typeof Ionicons.glyphMap }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), backgroundColor: c.card, borderRadius: radius.md, paddingHorizontal: space(3), borderWidth: 1, borderColor: c.border }}>
      <Ionicons name={icon} size={18} color={c.textFaint} />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.textFaint} autoCorrect={false} style={{ flex: 1, color: c.text, paddingVertical: space(3), fontSize: 15 }} />
      {value.length > 0 && <Pressable onPress={() => onChange('')} hitSlop={8} accessibilityLabel="Rensa"><Ionicons name="close-circle" size={18} color={c.textFaint} /></Pressable>}
    </View>
  );
}
