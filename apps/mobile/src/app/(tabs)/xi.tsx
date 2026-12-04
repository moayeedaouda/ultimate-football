import { Ionicons } from '@expo/vector-icons';
import { analyzeXI, decodeXI, type SavedXI, type XIKind } from '@ufa/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Field, MenuRow } from '@/components/feature';
import { Card, Divider, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { XI_KIND_LABEL, XIPitch } from '@/components/xi';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

/** Mina elvor: sparade elvor (lokalt på enheten), nya elvor, delade elvor och appens genererade elvor. */
export default function MyXIs() {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const lineups = usePrefs((s) => s.lineups);
  const comps = usePrefs((s) => s.competitions);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  // Delningslänk: ultimatefootball://xi?code=… öppnar elvan direkt.
  const { code: linkCode } = useLocalSearchParams<{ code?: string }>();
  useEffect(() => {
    if (linkCode) router.push({ pathname: '/xi/[id]', params: { id: 'new', code: linkCode } });
  }, [linkCode]);

  const importCode = () => {
    try {
      const raw = code.trim().replace(/^.*[?&]code=/, '');
      decodeXI(raw);
      setError(null);
      router.push({ pathname: '/xi/[id]', params: { id: 'new', code: raw } });
      setCode('');
    } catch {
      setError('Koden kunde inte läsas. Kontrollera att hela koden kom med.');
    }
  };
  const toggleCompare = (id: string) => setCompare((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id].slice(-2)));
  const thumb = Math.min(140, (width - space(16)) / 2.6);

  return (
    <Screen>
      <SectionHeader title="Skapa ny elva" icon="add-circle" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
        {(['dream', 'league', 'club', 'national', 'season'] as XIKind[]).map((k) => (
          <Pill key={k} label={XI_KIND_LABEL[k]} icon="add" onPress={() => router.push({ pathname: '/xi/[id]', params: { id: 'new', kind: k } })} />
        ))}
      </View>

      <SectionHeader title={`Sparade elvor (${lineups.length})`} icon="grid" action={compare.length === 2 ? 'Jämför valda' : undefined} onAction={() => router.push({ pathname: '/xi/compare', params: { a: compare[0], b: compare[1] } })} />
      {lineups.length === 0 ? (
        <Text style={{ color: c.textDim }}>Du har inga sparade elvor ännu. Elvor sparas bara på den här enheten.</Text>
      ) : (
        <Card>
          {lineups.map((xi: SavedXI, i) => {
            const a = analyzeXI(xi);
            const sel = compare.includes(xi.id);
            return (
              <View key={xi.id}>{i > 0 && <Divider />}
                <Pressable onPress={() => router.push({ pathname: '/xi/[id]', params: { id: xi.id } })} style={{ flexDirection: 'row', gap: space(3), padding: space(3), alignItems: 'center' }}>
                  <XIPitch xi={xi} width={thumb} readOnly />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={[font.h3, { color: c.text }]}>{xi.name}</Text>
                    <Text style={[font.small, { color: c.textDim }]}>{XI_KIND_LABEL[xi.kind]} · {xi.formation}</Text>
                    <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{a.filled}/11 spelare{a.positionalFit !== null ? ` · positionspassning ${a.positionalFit}%` : ''}</Text>
                    <Pressable onPress={() => toggleCompare(xi.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }} accessibilityRole="checkbox" accessibilityState={{ checked: sel }}>
                      <Ionicons name={sel ? 'checkbox' : 'square-outline'} size={16} color={sel ? c.accent : c.textFaint} />
                      <Text style={[font.small, { color: sel ? c.accent : c.textDim }]}>Jämför</Text>
                    </Pressable>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </Card>
      )}

      <SectionHeader title="Genererade elvor" icon="sparkles" />
      <Text style={[font.small, { color: c.textDim, fontWeight: '400' }]}>Veckans, månadens och säsongens elva räknas fram ur appens matchbetyg för spelade matcher – bara spelare med betyg från riktiga matchdata.</Text>
      {comps.length === 0 ? <UnavailableNote compact info="Följ en liga för att se dess genererade elvor." /> : (
        <Card>
          {comps.slice(0, 6).flatMap((comp) => (['week', 'month', 'season'] as const).map((k) => ({ comp, k }))).map(({ comp, k }, i) => (
            <View key={`${comp.id}-${k}`}>{i > 0 && <Divider />}
              <MenuRow icon={k === 'week' ? 'calendar' : k === 'month' ? 'calendar-number' : 'trophy'} title={`${k === 'week' ? 'Veckans' : k === 'month' ? 'Månadens' : 'Säsongens'} elva`} sub={comp.name} onPress={() => router.push({ pathname: '/xi/[id]', params: { id: 'new', period: k, competition: comp.id } })} />
            </View>
          ))}
        </Card>
      )}

      <SectionHeader title="Öppna delad elva" icon="link" />
      <Field value={code} onChange={setCode} placeholder="Klistra in delningskod eller länk" icon="link" />
      {error && <Text style={{ color: c.loss }}>{error}</Text>}
      <View style={{ flexDirection: 'row' }}><Pill label="Öppna" icon="open-outline" active={!!code.trim()} onPress={importCode} /></View>
    </Screen>
  );
}
