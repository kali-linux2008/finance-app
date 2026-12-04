// Hero-kaart met gouden lijst (Doelen, Inkomen, Rapporten, …) en de vermogensreeks voor de grafiek op het Overzicht.
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { PER, portfolioSeries, type Period } from '../lib/series';
import { getHistory, type Point } from '../lib/api';
import { useColors } from '../state/app';
import { useData } from '../state/data';
import { hero } from '../theme/tokens';

/** Kaart met gouden lijst; de achtergrond volgt het thema (Privé: zwart-goud, anders blauw). */
export function HeroFrame({ children }: { children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginTop: 4, marginHorizontal: 16, borderRadius: 28, padding: 1, backgroundImage: c.heroFrame, boxShadow: `0 28px 56px -28px ${c.heroGlow}` }}>
      <View style={{ borderRadius: 27, backgroundImage: `${c.heroGloss}, ${c.heroBg}`, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)', paddingTop: 19, paddingHorizontal: 23, paddingBottom: 15 }}>
        <View pointerEvents="none" style={{ position: 'absolute', top: 5, left: 5, right: 5, bottom: 5, borderWidth: 1, borderColor: hero.innerFrame, borderRadius: 22 }} />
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
