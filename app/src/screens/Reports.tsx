// Rapporten: jaaroverzicht met per maand de waarde, inleg, resultaat, dividend en wat je verdiende
// en uitgaf. Uit de metingen van je server en je Rabobank-afschrift.
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeroFrame } from '../components/Hero';
import { Icon } from '../components/Icon';
import { ScreenIn } from '../components/motion';
import { T } from '../components/T';
import { Card, GoldCaption, IconButton, Segmented } from '../components/ui';
import { useMoney } from '../hooks/useMoney';
import { monthName } from '../lib/activity';
import { getReport, type Report } from '../lib/api';
import { num } from '../lib/format';
import { useColors } from '../state/app';
import { useData } from '../state/data';
import { hero } from '../theme/tokens';

/** Voorbeeldjaar (ook gebruikt door de jaarbrief). */
export function sampleReport(year: number): Report {
  const months = Array.from({ length: 10 }, (_, i) => {
    const start = 52000 + i * 1300;
    return { month: `${year}-${String(i + 1).padStart(2, '0')}`, start, end: start + 1300, inleg: 650, dividend: [4, 11, 70, 0, 4, 78, 11, 5, 70, 0][i], in: 2210, uit: 1250, result: 650 };
  });
  return { year, months, start: 52000, end: 65000, inleg: 6500, dividend: 253, in: 22100, uit: 12500, result: 6500, resultPct: 11.1 };
}

export function Reports() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { money, signed } = useMoney();
  const { live, server } = useData();
  const thisYear = live ? new Date().getFullYear() : 2026;
  const [year, setYear] = useState(thisYear);
  const [data, setData] = useState<Report | null>(live ? null : sampleReport(thisYear));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!live || !server) return;
    setLoading(true);
    try {
      setData(await getReport(server, year));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [live, server, year]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const pick = (y: string) => {
    setYear(Number(y));
    if (!live) setData(sampleReport(Number(y)));
  };

  return (
    <ScreenIn style={{ backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 4, height: 56 }}>
        <IconButton name="arrow_back" size={24} onPress={() => router.back()} />
        <T size={16} w={700} style={{ marginLeft: 4 }}>Rapporten</T>
      </View>
      <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 12 }}>
        <Segmented items={[[String(thisYear - 1), String(thisYear - 1)], [String(thisYear), String(thisYear)]]} value={String(year)} onChange={pick} weights={[700, 600]} />
      </View>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}
        showsVerticalScrollIndicator={false}
        refreshControl={live ? <RefreshControl refreshing={loading} onRefresh={load} tintColor={c.gold} colors={[c.accent]} /> : undefined}
      >
        {error ? <T size={13} color={c.neg} style={{ paddingHorizontal: 24 }}>{error}</T> : null}
        {!data && !error ? <ActivityIndicator color={c.gold} style={{ marginTop: 48 }} /> : null}
        {data ? (
          <>
            <HeroFrame>
              <T size={11} w={600} color={hero.label} style={{ letterSpacing: 11 * 0.14, textTransform: 'uppercase' }}>{`Jaaroverzicht ${data.year}`}</T>
              <T serif size={36} color={hero.amount} num style={{ marginTop: 8 }}>{data.result != null ? signed(data.result) : '—'}</T>
              <T size={12} color={c.heroMuted} style={{ marginTop: 4 }}>
                {data.result != null
                  ? `Resultaat na inleg${data.resultPct != null ? ` · ${data.resultPct >= 0 ? '+' : '−'}${num(Math.abs(data.resultPct), 1, 1)}%` : ''}`
                  : 'Nog te weinig metingen voor een resultaat'}
              </T>
              <View style={{ flexDirection: 'row', marginTop: 14, gap: 12 }}>
                <Stat label="Begin" value={data.start != null ? money(data.start) : '—'} />
                <Stat label="Nu / eind" value={data.end != null ? money(data.end) : '—'} />
                <Stat label="Ingelegd" value={money(data.inleg)} />
              </View>
            </HeroFrame>

            <Pressable onPress={() => router.push('/jaarbrief')} style={{ marginTop: 12, marginHorizontal: 16, padding: 18, borderRadius: 20, borderWidth: 1, borderColor: c.goldLine, backgroundImage: c.surfaceGrad, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Icon name="edit_note" size={22} color={c.gold} />
              <View style={{ flex: 1 }}>
                <T size={14} w={700}>Lees je jaarbrief</T>
                <T size={12} color={c.muted}>Je jaar als aandeelhoudersbrief</T>
              </View>
              <Icon name="chevron_right" size={18} color={c.faint} />
            </Pressable>

            <Card style={{ marginTop: 14, marginHorizontal: 16, padding: 16, gap: 8 }}>
              <Line k="Dividend ontvangen" v={money(data.dividend, true)} />
              <Line k="Inkomsten (bank)" v={money(data.in)} />
              <Line k="Uitgaven (bank)" v={money(data.uit)} />
              <Line k="Gespaard en belegd" v={signed(data.in - data.uit)} strong />
            </Card>

            <View style={{ paddingTop: 26, paddingHorizontal: 24, paddingBottom: 10 }}>
              <GoldCaption>Per maand</GoldCaption>
            </View>
            <Card style={{ marginHorizontal: 16, paddingVertical: 4 }}>
              <View style={{ flexDirection: 'row', paddingVertical: 8, paddingHorizontal: 14 }}>
                {['Maand', 'Waarde', 'Inleg', 'Resultaat'].map((h, i) => (
                  <T key={h} size={11} w={600} color={c.muted} style={{ flex: i ? 1 : 0.8, textAlign: i ? 'right' : 'left' }}>{h}</T>
                ))}
              </View>
              {[...data.months].reverse().map((m) => (
                <View key={m.month} style={{ flexDirection: 'row', paddingVertical: 9, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: c.line }}>
                  <T size={13} w={600} style={{ flex: 0.8 }}>{monthName(m.month, true)}</T>
                  <T size={13} num style={{ flex: 1, textAlign: 'right' }}>{m.end != null ? money(m.end) : '—'}</T>
                  <T size={13} num color={c.muted} style={{ flex: 1, textAlign: 'right' }}>{m.inleg ? money(m.inleg) : '—'}</T>
                  <T size={13} w={600} num color={m.result == null ? c.muted : m.result >= 0 ? c.pos : c.neg} style={{ flex: 1, textAlign: 'right' }}>
                    {m.result != null ? signed(m.result) : '—'}
                  </T>
                </View>
              ))}
            </Card>
            <T size={12} lh={1.5} color={c.faint} style={{ paddingTop: 16, paddingHorizontal: 24, textAlign: 'center' }}>
              Resultaat = waarde aan het eind − aan het begin − inleg. De inleg komt uit je Rabobank-afschrift; maanden zonder metingen van de server tonen een streepje.
            </T>
          </>
        ) : null}
      </ScrollView>
    </ScreenIn>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <T size={11} color={c.heroMuted}>{label}</T>
      <T size={14} w={600} num color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit style={{ marginTop: 2 }}>{value}</T>
    </View>
  );
}

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <T size={14} color={strong ? c.ink : c.muted}>{k}</T>
      <T size={14} w={strong ? 700 : 600} num color={strong ? c.gold : c.ink}>{v}</T>
    </View>
  );
}
