import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { type ColorValue, Pressable, useWindowDimensions, View } from 'react-native';
import { font, space, useTheme } from '@/lib/theme';

function HeaderActions() {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space(4), marginRight: space(4) }}>
      <Pressable onPress={() => router.push('/search')} hitSlop={10} accessibilityLabel="Sök"><Ionicons name="search" size={22} color={c.text} /></Pressable>
      <Pressable onPress={() => router.push('/settings')} hitSlop={10} accessibilityLabel="Inställningar"><Ionicons name="settings-outline" size={22} color={c.text} /></Pressable>
    </View>
  );
}

/**
 * Huvudmenyn: Hem, Live, Matcher, Nyheter, TV-guide, Ligor, Spelare, Mina elvor, AI-analytiker, Favoriter.
 * På mobil visas de fem första som flikar och resten under "Mer"; på surfplatta/bred skärm
 * visas alla tio som en sidomeny.
 */
type TabDef = { name: string; title: string; icon: keyof typeof Ionicons.glyphMap; header?: string; primary: boolean };
const TABS: TabDef[] = [
  { name: 'index', title: 'Hem', icon: 'home', header: 'Ultimate Football', primary: true },
  { name: 'live', title: 'Live', icon: 'radio', primary: true },
  { name: 'matches', title: 'Matcher', icon: 'football', primary: true },
  { name: 'news', title: 'Nyheter', icon: 'newspaper', primary: true },
  { name: 'tv', title: 'TV-guide', icon: 'tv', primary: true },
  { name: 'leagues', title: 'Ligor', icon: 'trophy', primary: false },
  { name: 'players', title: 'Spelare', icon: 'person', primary: false },
  { name: 'xi', title: 'Mina elvor', icon: 'grid', primary: false },
  { name: 'ai', title: 'AI-analytiker', icon: 'sparkles', primary: false },
  { name: 'favorites', title: 'Favoriter', icon: 'star', primary: false },
  { name: 'more', title: 'Mer', icon: 'ellipsis-horizontal-circle', primary: true },
];

export default function TabsLayout() {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} size={size} color={color as string} />;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: c.surface },
        headerTintColor: c.text,
        headerShadowVisible: false,
        headerTitleStyle: { ...font.h2 },
        headerRight: () => <HeaderActions />,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border, borderRightColor: c.border },
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.textFaint,
        tabBarLabelStyle: { fontSize: wide ? 13 : 10.5, fontWeight: '600' },
        sceneStyle: { backgroundColor: c.bg },
        ...(wide ? { tabBarPosition: 'left' as const, tabBarVariant: 'material' as const, tabBarLabelPosition: 'beside-icon' as const } : {}),
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            headerTitle: tab.header ?? tab.title,
            tabBarIcon: icon(tab.icon),
            // Mobil: sekundära sektioner nås via "Mer" (fliken döljs men rutten finns kvar).
            // Bred skärm: allt i sidomenyn.
            ...(wide || tab.primary ? {} : { tabBarItemStyle: { display: 'none' as const } }),
          }}
        />
      ))}
    </Tabs>
  );
}
