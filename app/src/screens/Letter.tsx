// Jaarbrief: je jaar als aandeelhoudersbrief, met de kerncijfers bovenaan zoals in een jaarverslag.
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMarkets } from '../components/CycleCard';
import { FadeUp, ScreenIn } from '../components/motion';
import { Cap } from '../components/PriveHero';
import { T } from '../components/T';
import { IconButton } from '../components/ui';
import { getPerformance, getReport, type Report } from '../lib/api';
import { reading } from '../lib/cycle';
import { monthsToTarget, reachLabel } from '../lib/goals';
import { letter } from '../lib/letter';
import { metrics } from '../lib/metrics';
import { fundCosts, resilience } from '../lib/risk';
import { portfolioSeries } from '../lib/series';
import { useApp, useColors } from '../state/app';
import { useData } from '../state/data';
import { sampleReport } from './Reports';

export function Letter() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { privacy } = useApp();
  const { live, server, positions, total, profile } = useData();
  const year = live ? new Date().getFullYear() : 2026;
  const markets = useMarkets();

  const [report, setReport] = useState<Report | null>(null);
  const [perf, setPerf] = useState<{ twr: number | null; bench: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!live || !server) return;
    let gone = false;
    getReport(server, year).then((r) => !gone && setReport(r)).catch((e: Error) => !gone && setError(e.message));
    getPerformance(server, '1J').then((p) => !gone && setPerf({ twr: p.twr, bench: p.benchTwr })).catch(() => !gone && setPerf({ twr: null, bench: null }));
    return () => {
      gone = true;
    };
  }, [live, server, year]);

  const l = useMemo(() => {
    const r = live ? report : sampleReport(year);
    if (!r) return null;
    let twr = perf?.twr ?? null;
    let bench = perf?.bench ?? null;
    if (!live) {
      const s = portfolioSeries('1J');
      const m = metrics(s.pf, s.sp, 52);
      twr = m.ret;
      bench = m.ret != null && m.alpha != null ? m.ret - m.alpha : null;
    }
    const costs = fundCosts(positions);
    const months = monthsToTarget(total, profile.monthly, profile.returnPct, profile.fire);
    const spx = markets?.find((m) => m.id === 'spx');
    return letter({
      name: profile.name, report: r, twr, benchTwr: bench,
      costYearly: costs.yearly, costPct: costs.pctOfTotal,
      resilience: resilience(positions, profile.buffer),
      cycle: spx ? reading(spx) : null,
      fireReach: months < 720 ? reachLabel(months, live ? new Date() : new Date(2026, 9, 1)) : null,
      fireTarget: profile.fire,
    });
  }, [live, report, perf, year, positions, total, profile, markets]);

  return (
    <ScreenIn style={{ backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 4, height: 56 }}>
        <IconButton name="arrow_back" size={24} label="Terug" onPress={() => router.back()} />
        <T size={16} w={700} style={{ marginLeft: 4 }}>Jaarbrief</T>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 + insets.bottom }} showsVerticalScrollIndicator={false}>
        {!l ? (
          <View style={{ padding: 40, alignItems: 'center', gap: 12 }}>
            {error ? <T size={14} color={c.neg} style={{ textAlign: 'center' }}>{error}</T> : <ActivityIndicator color={c.gold} />}
          </View>
        ) : (
          <>
            <View style={{ paddingHorizontal: 26, paddingTop: 18 }}>
              <Cap>{l.title}</Cap>
              <T serif size={30} lh={1.2} style={{ marginTop: 14 }}>Aan de aandeelhouder van je eigen vermogen</T>
            </View>

            <FadeUp style={{ marginTop: 24, marginHorizontal: 26, flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderTopColor: c.rule }}>
              {l.figures.map(([k, v], i) => (
                <View key={k} style={{ width: '50%', paddingVertical: 12, paddingLeft: i % 2 ? 14 : 0, borderBottomWidth: 1, borderBottomColor: c.rule, borderLeftWidth: i % 2 ? 1 : 0, borderLeftColor: c.line, gap: 4 }}>
                  <T size={11} color={c.muted}>{k}</T>
                  <T serif size={19} num numberOfLines={1} adjustsFontSizeToFit>{privacy && !/%|pp/.test(v) ? '••••' : v}</T>
                </View>
              ))}
            </FadeUp>

            <FadeUp index={1} style={{ marginTop: 30, marginHorizontal: 26, gap: 16 }}>
              <T serif size={18}>{l.greeting}</T>
              {l.paragraphs.map((p, i) => (
                <T key={i} serif size={17} lh={1.62}>{privacy ? p.replace(/€ [\d.,]+/g, '€ ••••') : p}</T>
              ))}
              <View style={{ marginTop: 10, gap: 4 }}>
                <T serif italic size={18} color={c.gold}>Meridian</T>
                <T size={11} color={c.faint}>
                  {live ? 'Op basis van je server en je Rabobank-afschrift.' : 'Voorbeelddata.'} Geen beleggingsadvies: alleen je eigen cijfers op een rij.
                </T>
              </View>
            </FadeUp>
          </>
        )}
      </ScrollView>
    </ScreenIn>
  );
}
