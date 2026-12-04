// Hero-kaart met gouden lijst (Doelen, Inkomen, Rapporten, …) en de vermogensreeks voor de grafiek op het Overzicht.
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, View } from 'react-native';
import { PER, portfolioSeries, type Period } from '../lib/series';
import { getHistory, type Point } from '../lib/api';
import { useColors } from '../state/app';
import { useData } from '../state/data';
import { hero } from '../theme/tokens';
import { useReducedMotion } from './motion';

/** Eén keer een lichtglans over de kaart bij het openen, zoals licht over een metalen pas. */
function Sheen() {
  const still = useReducedMotion();
  const [k] = useState(() => new Animated.Value(0));
  const [w, setW] = useState(0);
  useEffect(() => {
    if (still || !w) return;
    Animated.timing(k, { toValue: 1, duration: 1400, delay: 500, useNativeDriver: true }).start();
  }, [k, still, w]);
  if (still) return null;
  return (
    <View pointerEvents="none" onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 27, overflow: 'hidden' }}>
      {w ? (
        <Animated.View style={{ position: 'absolute', top: -40, bottom: -40, width: w * 0.45, transform: [{ translateX: k.interpolate({ inputRange: [0, 1], outputRange: [-w * 0.6, w * 1.1] }) }, { rotate: '18deg' }],
          backgroundImage: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,244,214,0.10) 50%, rgba(255,255,255,0))' }} />
      ) : null}
    </View>
  );
}

/** Kaart met gouden lijst; de achtergrond volgt het thema (Privé: zwart met de blauwe kaart). */
export function HeroFrame({ children }: { children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginTop: 4, marginHorizontal: 16, borderRadius: 28, padding: 1, backgroundImage: c.heroFrame, boxShadow: `0 28px 56px -28px ${c.heroGlow}` }}>
      <View style={{ borderRadius: 27, backgroundImage: `${c.heroGloss}, ${c.heroBg}`, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)', paddingTop: 19, paddingHorizontal: 23, paddingBottom: 15 }}>
        <View pointerEvents="none" style={{ position: 'absolute', top: 5, left: 5, right: 5, bottom: 5, borderWidth: 1, borderColor: hero.innerFrame, borderRadius: 22 }} />
        <Sheen />
        {children}
      </View>
    </View>
  );
}

/** Reeks voor de hero: voorbeelddata, of het echte verloop dat je server bijhoudt. */
export function useHeroSeries(period: Period) {
  const { live, server, asOf } = useData();
  const [points, setPoints] = useState<{ period: Period; pts: Point[] } | null>(null);
  useEffect(() => {
    if (!live || !server) return;
    let gone = false;
    getHistory(server, period)
      .then((pts) => !gone && setPoints({ period, pts }))
      .catch(() => !gone && setPoints({ period, pts: [] }));
    return () => {
      gone = true;
    };
  }, [live, server, period, asOf]);

  if (!live) {
    const s = portfolioSeries(period);
    return { pf: s.pf, sp: s.sp, bt: s.bt, labels: s.labels, benchmarks: true };
  }
  const pts = points?.period === period ? points.pts : [];
  return { pf: pts.map((p) => p.v), sp: [], bt: [], labels: pts.map((p) => PER[period].label(new Date(p.t * 1000))), benchmarks: false };
}
