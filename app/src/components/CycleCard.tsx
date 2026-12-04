// Cyclus-thermometer: waar de S&P 500 en Bitcoin in hun cyclus staan (angst → euforie).
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Pressy, useReducedMotion } from './motion';
import { getCycle, type Market } from '../lib/api';
import { reading, SAMPLE_MARKETS, type Phase } from '../lib/cycle';
import { num } from '../lib/format';
import { useColors } from '../state/app';
import { useData } from '../state/data';
import type { Palette } from '../theme/tokens';
import { Icon } from './Icon';
import { Cap } from './PriveHero';
import { T } from './T';

/** Markten van je server, of de voorbeelddata. Null zolang er (nog) niets is. */
export function useMarkets(): Market[] | null {
  const { live, server } = useData();
  const [list, setList] = useState<Market[] | null>(null);
  useEffect(() => {
    if (!live || !server) return;
    let gone = false;
    getCycle(server).then((m) => !gone && setList(m)).catch(() => !gone && setList([]));
    return () => {
      gone = true;
    };
  }, [live, server]);
  return live ? list : SAMPLE_MARKETS;
}

const phaseColor = (c: Palette, p: Phase) => ({ angst: c.bench, correctie: c.pos, normaal: c.muted, euforie: c.neg })[p];

/** `full`: met uitleg per markt (Risico-scherm); anders compact met een tik naar dat scherm. */
export function CycleCard({ full }: { full?: boolean }) {
  const c = useColors();
  const markets = useMarkets();
  if (!markets?.length) return null;
  const body = (
    <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Cap>Marktcyclus</Cap>
        {!full ? <Icon name="chevron_right" size={16} color={c.faint} /> : null}
      </View>
      {full ? (
        <T serif italic size={19} lh={1.45} style={{ marginTop: 12 }}>
          Je kunt niet voorspellen waar de markt heen gaat. Wel weten waar we nu staan.
        </T>
      ) : null}
      <View style={{ marginTop: 14, gap: full ? 22 : 14 }}>
        {markets.map((m) => {
          const r = reading(m);
          return (
            <View key={m.id} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <T size={14} w={600}>{m.name}</T>
                <T size={12} num color={c.muted}>
                  {m.drawdown > -0.5 ? 'op de top' : `${num(Math.abs(m.drawdown), 0, 0)}% onder de top`} · <T size={12} w={700} color={phaseColor(c, r.phase)}>{r.label}</T>
                </T>
              </View>
              <Gauge heat={r.heat} />
              {full ? <T size={12.5} lh={1.5} color={c.muted}>{r.text}</T> : null}
            </View>
          );
        })}
      </View>
      {full ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
          <T size={10.5} color={c.faint}>Angst</T>
          <T size={10.5} color={c.faint}>Euforie</T>
        </View>
      ) : null}
    </>
  );
  return full ? (
    <View style={{ marginHorizontal: 22 }}>{body}</View>
  ) : (
    <Pressy onPress={() => router.push('/risico')} style={{ marginHorizontal: 16, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: c.line, backgroundImage: c.surfaceGrad }}>
      {body}
    </Pressy>
  );
}

/** Balk van angst (koel) naar euforie (warm) met een gouden markering. */
function Gauge({ heat }: { heat: number }) {
  const c = useColors();
  const still = useReducedMotion();
  // De stip schuift vanaf "angst" naar zijn plek, zodat je ziet dat het een schaal is.
  const [k] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(k, { toValue: heat, duration: still ? 0 : 1100, delay: 200, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: false }).start();
  }, [k, heat, still]);
  const left = k.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={{ height: 14, justifyContent: 'center' }} accessibilityLabel={`Thermometer: ${Math.round(heat * 100)} van 100`}>
      <View style={{ height: 4, borderRadius: 2, backgroundImage: `linear-gradient(90deg, ${c.bench}, ${c.pos} 35%, ${c.muted} 65%, ${c.neg})`, opacity: 0.55 }} />
      <Animated.View style={{ position: 'absolute', left, marginLeft: -6, width: 12, height: 12, borderRadius: 6, backgroundColor: c.bg, borderWidth: 2, borderColor: c.gold }} />
    </View>
  );
}
