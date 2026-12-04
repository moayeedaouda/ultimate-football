import { Ionicons } from '@expo/vector-icons';
import type { SourceInfo, Unavailable as UnavailableT } from '@ufa/core';
import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { relativeTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';

export function Screen({ children, onRefresh, refreshing = false, padded = true, header }: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; padded?: boolean; header?: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      <ScrollView
        contentContainerStyle={{ padding: padded ? space(4) : 0, paddingBottom: insets.bottom + space(10), gap: space(4) }}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.accent} /> : undefined}
      >
        {children}
      </ScrollView>
    </View>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: ViewStyle; onPress?: () => void }) {
  const { c } = useTheme();
  const s = [{ backgroundColor: c.card, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, overflow: 'hidden' as const }, style];
  if (onPress) return <Pressable onPress={onPress} style={({ pressed }) => [...s, { opacity: pressed ? 0.85 : 1 }]}>{children}</Pressable>;
  return <View style={s}>{children}</View>;
}

export function SectionHeader({ title, action, onAction, icon }: { title: string; action?: string; onAction?: () => void; icon?: keyof typeof Ionicons.glyphMap }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: -space(1) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
        {icon && <Ionicons name={icon} size={18} color={c.accent} />}
        <Text style={[font.h3, { color: c.text }]}>{title}</Text>
      </View>
      {action && (
        <Pressable onPress={onAction} hitSlop={10}>
          <Text style={[font.small, { color: c.accent }]}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function Crest({ uri, name, size = 24 }: { uri?: string; name: string; size?: number }) {
  const { c } = useTheme();
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size }} contentFit="contain" transition={150} accessibilityLabel={name} />;
  const initials = name.replace(/\b(FC|AFC|CF|IF|FF|BK|AIK)\b/g, (m) => (name.trim() === m ? m : '')).trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase() || name.slice(0, 2);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.border }}>
      <Text style={{ color: c.textDim, fontSize: size * 0.36, fontWeight: '800' }}>{initials}</Text>
    </View>
  );
}

export function Avatar({ uri, name, size = 44 }: { uri?: string; name: string; size?: number }) {
  const { c } = useTheme();
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.cardAlt }} contentFit="cover" accessibilityLabel={name} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="person" size={size * 0.5} color={c.textFaint} />
    </View>
  );
}

export function LiveDot() {
  const { c } = useTheme();
  return <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.live }} />;
}

export function Pill({ label, active, onPress, icon }: { label: string; active?: boolean; onPress?: () => void; icon?: keyof typeof Ionicons.glyphMap }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space(3.5), paddingVertical: space(2), borderRadius: radius.pill, backgroundColor: active ? c.accent : c.cardAlt }}
    >
      {icon && <Ionicons name={icon} size={14} color={active ? c.accentText : c.textDim} />}
      <Text style={[font.small, { color: active ? c.accentText : c.textDim, fontWeight: '700' }]}>{label}</Text>
    </Pressable>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string }>; value: T; onChange: (t: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2), paddingVertical: space(1) }}>
      {tabs.map((t) => <Pill key={t.id} label={t.label} active={t.id === value} onPress={() => onChange(t.id)} />)}
    </ScrollView>
  );
}

/** Förklarar varför data saknas – appen visar aldrig påhittade värden. */
export function UnavailableNote({ info, compact }: { info: Pick<UnavailableT, 'message' | 'reason'> | string; compact?: boolean }) {
  const { c } = useTheme();
  const message = typeof info === 'string' ? info : info.message;
  const reason = typeof info === 'string' ? undefined : info.reason;
  const icon = reason === 'not-configured' || reason === 'not-in-plan' ? 'key-outline' : reason === 'error' ? 'cloud-offline-outline' : 'information-circle-outline';
  return (
    <View style={{ flexDirection: 'row', gap: space(3), padding: compact ? space(3) : space(4), backgroundColor: c.cardAlt, borderRadius: radius.md, alignItems: 'flex-start' }}>
      <Ionicons name={icon} size={18} color={c.textDim} style={{ marginTop: 1 }} />
      <Text style={[font.small, { color: c.textDim, flex: 1, lineHeight: 19 }]}>{message}</Text>
    </View>
  );
}

export function SourceTag({ source }: { source?: SourceInfo }) {
  const { c } = useTheme();
  const t = useT();
  const lang = usePrefs((s) => s.language);
  if (!source) return null;
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <Ionicons name={source.live ? 'radio-outline' : 'archive-outline'} size={12} color={c.textFaint} />
        <Text style={[font.tiny, { color: c.textFaint }]}>
          {t('source')}: {source.provider} · {source.live ? 'live' : t('notLive')} · {t('updated')} {relativeTime(source.fetchedAt, lang)}
        </Text>
      </View>
      {source.note && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{source.note}</Text>}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ padding: space(8), alignItems: 'center', gap: space(3) }}>
      <ActivityIndicator color={c.accent} />
      {label && <Text style={{ color: c.textDim }}>{label}</Text>}
    </View>
  );
}

export function ErrorState({ error, onRetry }: { error: Error | null; onRetry?: () => void }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <Card style={{ padding: space(4), gap: space(3), alignItems: 'flex-start' }}>
      <Text style={{ color: c.text }}>{error?.message ?? 'Något gick fel'}</Text>
      {onRetry && <Pill label={t('retry')} onPress={onRetry} icon="refresh" />}
    </Card>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center' }, style]}>{children}</View>;
}

export function Divider() {
  const { c } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />;
}

export function FollowButton({ following, onPress }: { following: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space(4), paddingVertical: space(2), borderRadius: radius.pill, borderWidth: 1.5, borderColor: c.accent, backgroundColor: following ? c.accent : 'transparent' }}
    >
      <Ionicons name={following ? 'star' : 'star-outline'} size={14} color={following ? c.accentText : c.accent} />
      <Text style={[font.small, { color: following ? c.accentText : c.accent, fontWeight: '700' }]}>{following ? t('following') : t('follow')}</Text>
    </Pressable>
  );
}

export function KeyValue({ label, value }: { label: string; value?: string | number | null }) {
  const { c } = useTheme();
  if (value === undefined || value === null || value === '') return null;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space(2.5), paddingHorizontal: space(4) }}>
      <Text style={[font.body, { color: c.textDim }]}>{label}</Text>
      <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{value}</Text>
    </View>
  );
}
