import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { type ColorValue, Pressable, View } from 'react-native';
import { useT } from '@/lib/i18n';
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

export default function TabsLayout() {
  const { c } = useTheme();
  const t = useT();
  const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} size={size} color={color as string} />;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: c.surface },
        headerTintColor: c.text,
        headerShadowVisible: false,
        headerTitleStyle: { ...font.h2 },
        headerRight: () => <HeaderActions />,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border },
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.textFaint,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('home'), headerTitle: 'Ultimate Football', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="matches" options={{ title: t('matches'), tabBarIcon: icon('football') }} />
      <Tabs.Screen name="leagues" options={{ title: t('leagues'), tabBarIcon: icon('trophy') }} />
      <Tabs.Screen name="news" options={{ title: t('news'), tabBarIcon: icon('newspaper') }} />
      <Tabs.Screen name="ai" options={{ title: t('analyst'), tabBarIcon: icon('sparkles') }} />
    </Tabs>
  );
}
