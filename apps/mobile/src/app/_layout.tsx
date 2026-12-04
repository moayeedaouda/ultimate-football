import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { focusManager, QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';

/**
 * Prestanda/batteri: frågor pausas när appen ligger i bakgrunden (focusManager), och
 * cachen sparas på enheten så att senaste data visas direkt vid start medan ny hämtas.
 */
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, gcTime: 24 * 60 * 60_000, retry: 2, refetchOnWindowFocus: true } },
});
const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'ufa-query-cache-v1', throttleTime: 2000 });

export default function RootLayout() {
  const { c, isDark } = useTheme();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
    return () => sub.remove();
  }, []);
  const navTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: { ...(isDark ? DarkTheme : DefaultTheme).colors, background: c.bg, card: c.surface, text: c.text, border: c.border, primary: c.accent, notification: c.live },
  };
  return (
    <SafeAreaProvider>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister,
          maxAge: 24 * 60 * 60_000,
          // Spara inte AI-svar eller sökningar i den beständiga cachen.
          dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' && !['search'].includes(String(q.queryKey[0])) },
        }}
      >
        <ThemeProvider value={navTheme}>
          <StatusBar style={isDark ? 'light' : 'dark'} />
          <Stack screenOptions={{ headerStyle: { backgroundColor: c.surface }, headerTintColor: c.text, headerShadowVisible: false, contentStyle: { backgroundColor: c.bg }, headerBackButtonDisplayMode: 'minimal' }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="match/[id]" options={{ title: '' }} />
            <Stack.Screen name="league/[id]" options={{ title: '' }} />
            <Stack.Screen name="team/[id]" options={{ title: '' }} />
            <Stack.Screen name="player/[id]" options={{ title: '' }} />
            <Stack.Screen name="compare" options={{ title: 'Jämför spelare' }} />
            <Stack.Screen name="search" options={{ title: 'Sök', presentation: 'modal' }} />
            <Stack.Screen name="settings" options={{ title: 'Inställningar' }} />
            <Stack.Screen name="news/[id]" options={{ title: 'Nyhet' }} />
            <Stack.Screen name="xi/[id]" options={{ title: 'Elva' }} />
            <Stack.Screen name="xi/compare" options={{ title: 'Jämför elvor' }} />
            <Stack.Screen name="graph/[id]" options={{ title: 'Kopplingar' }} />
            <Stack.Screen name="national" options={{ title: 'Landslag' }} />
            <Stack.Screen name="injuries" options={{ title: 'Skaderadar' }} />
            <Stack.Screen name="transfers" options={{ title: 'Transferradar' }} />
            <Stack.Screen name="birthdays" options={{ title: 'Födelsedagar' }} />
            <Stack.Screen name="finder" options={{ title: 'Smart Match Finder' }} />
            <Stack.Screen name="timeline" options={{ title: 'Tidslinje' }} />
            <Stack.Screen name="stats" options={{ title: 'Statistik' }} />
            <Stack.Screen name="sources" options={{ title: 'Datakällor' }} />
          </Stack>
        </ThemeProvider>
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}
