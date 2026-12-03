// Inkomen & dividend: ontvangen dividend van Trading 212 (12 maanden), per aandeel, en wat je de
// komende maanden ongeveer kunt verwachten (op basis van vorig jaar; Trading 212 geeft geen kalender).
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeroFrame } from '../components/Hero';
import { Icon } from '../components/Icon';
import { ScreenIn } from '../components/motion';
import { T } from '../components/T';
import { Card, GoldCaption, IconButton } from '../components/ui';
import { useMoney } from '../hooks/useMoney';
import { monthName } from '../lib/activity';
import { getIncome, type IncomeState } from '../lib/api';
import { fmtDayMonth } from '../lib/format';
import { useColors } from '../state/app';
import { useData } from '../state/data';
import { hero } from '../theme/tokens';

const SAMPLE: IncomeState = {
  months: ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']
    .map((month, i) => ({ month, amount: [0, 81.3, 4.1, 11.2, 70.1, 0, 4.4, 77.9, 11.2, 4.5, 70.1, 0][i] })),
  byTicker: [{ tk: 'VWCE', total: 299.4, count: 4, last: '2026-09-29' }, { tk: 'ASML', total: 44.8, count: 4, last: '2026-08-06' }, { tk: 'AAPL', total: 18.6, count: 4, last: '2026-08-14' }],
  expected: [{ month: '2026-11', tk: 'ASML', amount: 11.2 }, { month: '2026-11', tk: 'AAPL', amount: 4.7 }, { month: '2026-12', tk: 'VWCE', amount: 71 }],
  total12m: 334.8, recent: [{ tk: 'VWCE', date: '2026-09-29', amount: 70.1 }, { tk: 'ASML', date: '2026-08-06', amount: 11.2 }],
  connected: true, error: null,
};

export function Income() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { money } = useMoney();
  const { live, server } = useData();
  const [data, setData] = useState<IncomeState | null>(live ? null : SAMPLE);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!live || !server) return;
    setLoading(true);
    try {
      setData(await getIncome(server));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [live, server]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const max = Math.max(1, ...(data?.months ?? []).map((m) => m.amount));
  const perMonth = data ? data.total12m / 12 : 0;

  return (
    <ScreenIn style={{ backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 4, height: 56 }}>
        <IconButton name="arrow_back" size={24} onPress={() => router.back()} />
        <T size={16} w={700} style={{ marginLeft: 4 }}>Inkomen & dividend</T>
      </View>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}
        showsVerticalScrollIndicator={false}
        refreshControl={live ? <RefreshControl refreshing={loading} onRefresh={load} tintColor={c.gold} colors={[c.accent]} /> : undefined}
      >
        {error || data?.error ? <T size={13} color={c.neg} style={{ paddingHorizontal: 24, paddingBottom: 8 }}>{error ?? data?.error}</T> : null}
        {!data && !error ? <ActivityIndicator color={c.gold} style={{ marginTop: 48 }} /> : null}
        {data && !data.connected ? (
          <T size={14} lh={1.5} color={c.muted} style={{ padding: 24 }}>Koppel Trading 212 op de server om je dividend te zien: python -m meridian bron trading212</T>
        ) : null}
        {data?.connected ? (
          <>
            <HeroFrame>
              <T size={11} w={600} color={hero.label} style={{ letterSpacing: 11 * 0.14, textTransform: 'uppercase' }}>Afgelopen 12 maanden</T>
              <T serif size={38} color={hero.amount} num style={{ marginTop: 8 }}>{money(data.total12m, true)}</T>
              <T size={12} color="#C4CCEF" style={{ marginTop: 4 }}>{`Dividend · gemiddeld ${money(perMonth, true)} per maand`}</T>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 70, marginTop: 16 }}>
                {data.months.map((m) => (
                  <View key={m.month} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                    <View style={{ width: '70%', height: Math.max(2, (m.amount / max) * 54), borderRadius: 3, backgroundColor: m.amount ? hero.rule : 'rgba(255,255,255,0.15)' }} />
                    <T size={9} color="#C4CCEF">{monthName(m.month, true).slice(0, 1)}</T>
                  </View>
                ))}
              </View>
            </HeroFrame>

            <View style={{ paddingTop: 26, paddingHorizontal: 24, paddingBottom: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <GoldCaption>Verwacht</GoldCaption>
              <T size={12} color={c.muted}>op basis van vorig jaar</T>
            </View>
            <Card style={{ marginHorizontal: 16, paddingVertical: 4 }}>
              {data.expected.length ? data.expected.map((e) => (
                <View key={`${e.month}-${e.tk}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 16 }}>
                  <Icon name="calendar_month" size={20} color={c.gold} />
                  <View style={{ flex: 1 }}>
                    <T size={14} w={600}>{e.tk}</T>
                    <T size={12} color={c.muted} style={{ marginTop: 2, textTransform: 'capitalize' }}>{monthName(e.month)}</T>
                  </View>
                  <T size={14} w={600} num>{`~${money(e.amount, true)}`}</T>
                </View>
              )) : <T size={13} color={c.muted} style={{ padding: 16 }}>Nog niets te verwachten in de komende drie maanden.</T>}
            </Card>

            {data.byTicker.length ? (
              <>
                <View style={{ paddingTop: 26, paddingHorizontal: 24, paddingBottom: 10 }}>
                  <GoldCaption>Per aandeel</GoldCaption>
                </View>
                <Card style={{ marginHorizontal: 16, paddingVertical: 8, paddingHorizontal: 16, gap: 10 }}>
                  {data.byTicker.map((r) => (
                    <View key={r.tk}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <T size={14} w={600}>{r.tk}</T>
                        <T size={14} w={600} num>{money(r.total, true)}</T>
                      </View>
                      <T size={12} color={c.muted} style={{ marginTop: 2 }}>{`${r.count}× uitgekeerd · laatst ${fmtDayMonth(new Date(`${r.last}T12:00:00`))}`}</T>
                    </View>
                  ))}
                </Card>
              </>
            ) : null}

            {data.recent.length ? (
              <>
                <View style={{ paddingTop: 26, paddingHorizontal: 24, paddingBottom: 10 }}>
                  <GoldCaption>Laatst ontvangen</GoldCaption>
                </View>
                <Card style={{ marginHorizontal: 16, paddingVertical: 4 }}>
                  {data.recent.map((d, i) => (
                    <View key={`${d.date}-${d.tk}-${i}`} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, paddingHorizontal: 16 }}>
                      <T size={14}>{`${d.tk} · ${fmtDayMonth(new Date(`${d.date}T12:00:00`))}`}</T>
                      <T size={14} w={600} num color={c.pos}>{`+${money(d.amount, true)}`}</T>
                    </View>
                  ))}
                </Card>
              </>
            ) : null}
            <T size={12} lh={1.5} color={c.faint} style={{ paddingTop: 16, paddingHorizontal: 24, textAlign: 'center' }}>
              Bedragen na ingehouden bronbelasting, zoals Trading 212 ze uitbetaalt. Crypto en rente op cash tellen hier niet mee.
            </T>
          </>
        ) : null}
      </ScrollView>
    </ScreenIn>
  );
}
