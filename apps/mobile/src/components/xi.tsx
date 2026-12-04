import { FORMATIONS, ROLE_FIT, type SavedXI, type Slot, type XIKind } from '@ufa/core';
import { useMemo, useRef } from 'react';
import { Animated, PanResponder, Pressable, Text, View } from 'react-native';
import { radius, useTheme } from '@/lib/theme';

export const XI_KIND_LABEL: Record<XIKind, string> = {
  dream: 'Drömelva', league: 'Ligaelva', club: 'Klubbelva', national: 'Landslagselva', season: 'Säsongselva', rating: 'Betygselva', week: 'Veckans elva', month: 'Månadens elva',
};

const ROLE_SHORT: Record<Slot['role'], string> = {
  GK: 'MV', LB: 'VB', CB: 'MB', RB: 'HB', LWB: 'VWB', RWB: 'HWB', DM: 'DM', CM: 'CM', LM: 'VM', RM: 'HM', AM: 'OM', LW: 'VY', RW: 'HY', ST: 'A',
};

const lastName = (n: string) => {
  const parts = n.replace(/\s*\(test\)$/i, '').trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(' ') : parts[0] ?? n;
};

/**
 * Planen för en egen elva. Spelare kan dras till en annan position (byter plats) eller
 * väljas genom att trycka. Positioner där spelarens grundposition inte passar rollen markeras.
 */
export function XIPitch({ xi, width, selected, onSlotPress, onSwap, readOnly }: {
  xi: SavedXI;
  width: number;
  selected?: string | null;
  onSlotPress?: (slotId: string) => void;
  onSwap?: (from: string, to: string) => void;
  readOnly?: boolean;
}) {
  const { c } = useTheme();
  const height = width * 1.32;
  const slots = FORMATIONS[xi.formation] ?? [];
  const pos = (s: Slot) => ({ left: (s.x / 100) * width, top: ((100 - s.y) / 100) * height });
  const size = Math.min(52, width / 7.5);

  const nearest = (x: number, y: number, except: string) => {
    let best: Slot | undefined, bestD = Infinity;
    for (const s of slots) {
      if (s.id === except) continue;
      const p = pos(s);
      const d = Math.hypot(p.left - x, p.top - y);
      if (d < bestD) { bestD = d; best = s; }
    }
    return bestD < size * 1.2 ? best : undefined;
  };

  return (
    <View style={{ width, height, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#145C3A' }}>
      {/* Linjer */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: height / 2, height: 2, backgroundColor: 'rgba(255,255,255,0.25)' }} />
      <View style={{ position: 'absolute', left: width / 2 - width * 0.14, top: height / 2 - width * 0.14, width: width * 0.28, height: width * 0.28, borderRadius: width, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)' }} />
      <View style={{ position: 'absolute', left: width * 0.22, right: width * 0.22, bottom: 0, height: height * 0.14, borderWidth: 2, borderBottomWidth: 0, borderColor: 'rgba(255,255,255,0.25)' }} />
      <View style={{ position: 'absolute', left: width * 0.22, right: width * 0.22, top: 0, height: height * 0.14, borderWidth: 2, borderTopWidth: 0, borderColor: 'rgba(255,255,255,0.25)' }} />
      {slots.map((s) => (
        <SlotView
          key={s.id}
          slot={s}
          xi={xi}
          at={pos(s)}
          size={size}
          selected={selected === s.id}
          readOnly={readOnly}
          onPress={() => onSlotPress?.(s.id)}
          onDrop={(dx, dy) => {
            const p = pos(s);
            const target = nearest(p.left + dx, p.top + dy, s.id);
            if (target) onSwap?.(s.id, target.id);
          }}
          accent={c.accent}
          warning={c.warning}
        />
      ))}
    </View>
  );
}

function SlotView({ slot, xi, at, size, selected, readOnly, onPress, onDrop, accent, warning }: {
  slot: Slot; xi: SavedXI; at: { left: number; top: number }; size: number; selected: boolean; readOnly?: boolean;
  onPress: () => void; onDrop: (dx: number, dy: number) => void; accent: string; warning: string;
}) {
  const p = xi.players[slot.id];
  const drag = useRef(new Animated.ValueXY()).current;
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;
  const responder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => !readOnly && !!p && Math.hypot(g.dx, g.dy) > 6,
    onPanResponderMove: Animated.event([null, { dx: drag.x, dy: drag.y }], { useNativeDriver: false }),
    onPanResponderRelease: (_, g) => {
      dropRef.current(g.dx, g.dy);
      drag.setValue({ x: 0, y: 0 });
    },
    onPanResponderTerminate: () => drag.setValue({ x: 0, y: 0 }),
  }), [drag, p, readOnly]);
  const fit = p?.position ? ROLE_FIT[slot.role][p.position] ?? 0 : undefined;
  const misfit = fit !== undefined && fit < 1;
  return (
    <Animated.View
      {...responder.panHandlers}
      style={{ position: 'absolute', left: at.left - size, top: at.top - size / 2, width: size * 2, alignItems: 'center', transform: drag.getTranslateTransform(), zIndex: selected ? 2 : 1 }}
    >
      <Pressable onPress={onPress} disabled={readOnly} accessibilityRole="button" accessibilityLabel={p ? `${p.name}, ${slot.role}` : `Tom position ${slot.role}`} style={{ alignItems: 'center' }}>
        <View style={{
          width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
          backgroundColor: p ? '#F2F5F9' : 'rgba(255,255,255,0.12)', borderWidth: selected ? 3 : misfit ? 2 : 1.5,
          borderColor: selected ? accent : misfit ? warning : 'rgba(255,255,255,0.5)', borderStyle: p ? 'solid' : 'dashed',
        }}>
          <Text style={{ color: p ? '#0B0F14' : '#fff', fontWeight: '800', fontSize: size * 0.28 }}>{p ? (p.name.match(/\b\w/g) ?? []).slice(0, 2).join('').toUpperCase() : '+'}</Text>
        </View>
        {size >= 30 && <Text numberOfLines={1} style={{ color: '#fff', fontSize: 11, fontWeight: '700', marginTop: 3, maxWidth: size * 2, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 3 }}>
          {p ? lastName(p.name) : ROLE_SHORT[slot.role]}
        </Text>}
        {p && size >= 30 && <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 9, fontWeight: '700' }}>{ROLE_SHORT[slot.role]}{misfit ? ' ⚠' : ''}</Text>}
      </Pressable>
    </Animated.View>
  );
}
