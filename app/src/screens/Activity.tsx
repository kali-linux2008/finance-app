// Activiteit: per maand je inkomsten, uitgaven en inleg uit je Rabobank-afschrift, met de transacties.
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../components/Icon';
import { FadeUp } from '../components/motion';
import { T } from '../components/T';
import { Button, Card, Chip, GoldCaption } from '../components/ui';
import { useMoney } from '../hooks/useMoney';
import { byDay, FILTERS, monthName, sampleActivity, sampleRecurring, saveRate, saveRateNote, topSpending, totals } from '../lib/activity';
import { getBankMonth, getBankSummary, getRecurring, type BankCategory, type BankMonth, type BankTx, type RecurringState, type Spending } from '../lib/api';
import { fmtDayMonth, share } from '../lib/format';
import { Cap } from '../components/PriveHero';
import { useColors } from '../state/app';
import { useData } from '../state/data';

const SPEND_COLORS = ['#6C80E0', '#C9A15A', '#7E9C8A', '#B07AA1', '#5FA8A0', '#A08A62', '#D98C6A', '#8A8A8A', '#9AA5D8'];

const ICONS: Record<BankCategory, IconName> = {
  t212: 'candlestick_chart', okx: 'currency_exchange', abo: 'autorenew', eigen: 'sync_alt', in: 'south_east', uit: 'north_east',
};

export function Activity() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { money, signed } = useMoney();
  const { live, server } = useData();
  const sample = live ? null : sampleActivity();
  const [months, setMonths] = useState<BankMonth[] | null>(sample?.months ?? null);
  const [month, setMonth] = useState<string | null>(sample?.months[0].month ?? null);
  const [txs, setTxs] = useState<BankTx[] | null>(sample?.txs ?? null);
  const [spending, setSpending] = useState<Spending[]>(sample?.spending ?? []);
  const [filter, setFilter] = useState('alles');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fixed, setFixed] = useState<RecurringState | null>(live ? null : sampleRecurring());
  const [showAllFixed, setShowAllFixed] = useState(false);

  const load = useCallback(async () => {
    if (!live || !server) return;
    setLoading(true);
    try {
      const s = await getBankSummary(server, 12);
      getRecurring(server).then(setFixed).catch(() => setFixed(null));
      setMonths(s.months);
      setMonth((m) => m ?? s.months[0]?.month ?? null);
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

  useEffect(() => {
    if (!live || !server || !month) return;
    let gone = false;
    getBankMonth(server, month)
      .then((r) => {
        if (gone) return;
        setTxs(r.transactions);
        setSpending(r.spending);
      })
      .catch((e) => !gone && setError((e as Error).message));
    return () => {
      gone = true;
    };
  }, [live, server, month]);

  const cur = months?.find((m) => m.month === month);
  const sum = totals(cur);
  const rate = saveRate(sum);
  const cats = FILTERS.find((f) => f[0] === filter)?.[2] ?? null;
  const days = txs ? byDay(txs, cats) : [];
  const top = txs ? topSpending(txs) : [];
  const maxBar = Math.max(1, ...(months ?? []).map((m) => Math.max(m.in, -m.uit)));
  let row = 0;

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 104 + insets.bottom }}
      showsVerticalScrollIndicator={false}
      refreshControl={live ? <RefreshControl refreshing={loading} onRefresh={load} tintColor={c.gold} colors={[c.accent]} progressViewOffset={insets.top} /> : undefined}
    >
      <T serif size={30} style={{ paddingTop: 16, paddingHorizontal: 24, paddingBottom: 8 }}>Activiteit</T>
      {error ? <T size={13} color={c.neg} style={{ paddingHorizontal: 24, paddingBottom: 8 }}>{error}</T> : null}
      {!months && !error ? <ActivityIndicator color={c.gold} style={{ marginTop: 48 }} /> : null}

      {months && !months.length ? (
        <View style={{ alignItems: 'center', paddingTop: 40, paddingHorizontal: 32, gap: 8 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="account_balance" size={32} color={c.gold} />
          </View>
          <T serif size={22} style={{ marginTop: 8 }}>Nog geen transacties</T>
          <T size={14} lh={1.5} color={c.muted} style={{ textAlign: 'center' }}>Stuur je Rabobank-afschrift (PDF of CSV), dan zie je hier per maand waar je geld heen gaat.</T>
          <Button block label="Afschrift kiezen" icon="add" onPress={() => router.push('/bank')} style={{ marginTop: 12, alignSelf: 'stretch' }} />
        </View>
      ) : null}

      {months?.length ? (
        <>
          {/* Staafjes per maand: inkomsten (groen) en uitgaven (rood); tik om een maand te kiezen. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }}>
            {[...months].reverse().map((m) => {
              const on = m.month === month;
              return (
                <Pressable key={m.month} onPress={() => setMonth(m.month)} accessibilityLabel={monthName(m.month)}
                  style={{ width: 44, alignItems: 'center', gap: 6, paddingVertical: 8, borderRadius: 14, backgroundColor: on ? c.surface : 'transparent', boxShadow: on ? c.goldRing : undefined }}>
                  <View style={{ height: 64, flexDirection: 'row', alignItems: 'flex-end', gap: 3 }}>
                    <View style={{ width: 9, height: Math.max(2, (m.in / maxBar) * 64), borderRadius: 3, backgroundColor: c.pos, opacity: on ? 1 : 0.6 }} />
                    <View style={{ width: 9, height: Math.max(2, (-m.uit / maxBar) * 64), borderRadius: 3, backgroundColor: c.neg, opacity: on ? 1 : 0.6 }} />
                  </View>
                  <T size={11} w={on ? 700 : 500} color={on ? c.ink : c.muted}>{monthName(m.month, true)}</T>
                </Pressable>
              );
            })}
          </ScrollView>

          <Card style={{ marginTop: 12, marginHorizontal: 16, paddingVertical: 4 }}>
            <View style={{ paddingTop: 12, paddingHorizontal: 16 }}>
              <T size={13} w={600} color={c.muted} style={{ textTransform: 'capitalize' }}>{month ? monthName(month) : ''}</T>
            </View>
            <View style={{ flexDirection: 'row' }}>
              <Stat label="Inkomsten" value={money(sum.income)} color={c.pos} />
              <Stat label="Uitgaven" value={money(sum.spent)} color={c.neg} divider />
              <Stat label="Belegd" value={money(sum.invested)} color={c.accent} divider />
            </View>
            <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingVertical: 10, paddingHorizontal: 16, flexDirection: 'row', justifyContent: 'space-between' }}>
              <T size={13} color={c.muted}>Over (na uitgaven en beleggen)</T>
              <T size={13} w={700} num color={sum.left >= 0 ? c.pos : c.neg}>{signed(sum.left)}</T>
            </View>
            {rate != null ? (
              <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingVertical: 12, paddingHorizontal: 16, gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <T size={13} color={c.muted}>Spaarquote</T>
                  <T serif size={20} num color={rate >= 10 ? c.gold : c.neg}>{rate}%</T>
                </View>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: c.line }}>
                  <View style={{ width: `${Math.max(0, Math.min(rate, 100))}%`, height: '100%', borderRadius: 2, backgroundColor: c.gold }} />
                </View>
                <T size={12} color={c.muted}>{saveRateNote(rate)}</T>
              </View>
            ) : null}
          </Card>

          {fixed?.items.length ? (
            <View style={{ marginTop: 26, marginHorizontal: 22 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.rule }}>
                <Cap>Vaste lasten & abonnementen</Cap>
                <T size={14} w={700} num>{money(fixed.perMonth)} p/m</T>
              </View>
              {(showAllFixed ? fixed.items : fixed.items.slice(0, 5)).map((f) => (
                <View key={f.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: c.line }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T size={14} w={600} numberOfLines={1}>{f.name}</T>
                    <T size={12} color={c.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                      {f.groupName}{f.next ? ` · volgende ~${fmtDayMonth(new Date(`${f.next}T12:00:00`))}` : ''}
                    </T>
                  </View>
                  <T size={14} w={600} num>{money(f.perMonth, true)}</T>
                </View>
              ))}
              {fixed.items.length > 5 ? (
                <Pressable onPress={() => setShowAllFixed((v) => !v)} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <T size={13} w={600} color={c.gold}>{showAllFixed ? 'Minder tonen' : `Alle ${fixed.items.length} tonen`}</T>
                </Pressable>
              ) : null}
              <T size={12} lh={1.5} color={c.muted} style={{ marginTop: 10 }}>
                Samen {money(fixed.perYear)} per jaar. Meridian herkent ze zelf: wat minstens 3 maanden ongeveer hetzelfde afgaat. Iets dat je niet meer gebruikt? Opzeggen scheelt elk jaar.
              </T>
            </View>
          ) : null}

          {spending.length ? (
            <>
              <View style={{ paddingTop: 22, paddingHorizontal: 24, paddingBottom: 10 }}>
                <GoldCaption>Uitgaven per soort</GoldCaption>
              </View>
              <Card style={{ marginHorizontal: 16, padding: 16, gap: 10 }}>
                <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: c.surface2 }}>
                  {spending.map((g, i) => <View key={g.group} style={{ width: `${(g.amount / Math.max(sum.spent, 1)) * 100}%`, backgroundColor: SPEND_COLORS[i % SPEND_COLORS.length] }} />)}
                </View>
                {spending.map((g, i) => (
                  <View key={g.group} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: SPEND_COLORS[i % SPEND_COLORS.length] }} />
                    <T size={14} style={{ flex: 1 }}>{g.name}</T>
                    <T size={13} color={c.muted} num>{share(sum.spent ? (g.amount / sum.spent) * 100 : 0)}</T>
                    <T size={14} w={600} num style={{ minWidth: 86, textAlign: 'right' }}>{money(g.amount, true)}</T>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {top.length ? (
            <>
              <View style={{ paddingTop: 22, paddingHorizontal: 24, paddingBottom: 10 }}>
                <GoldCaption>Grootste uitgaven</GoldCaption>
              </View>
              <Card style={{ marginHorizontal: 16, paddingVertical: 8, paddingHorizontal: 16, gap: 10 }}>
                {top.map((t) => (
                  <View key={t.name}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <T size={14} numberOfLines={1} style={{ flex: 1 }}>{t.name}</T>
                      <T size={14} w={600} num>{money(t.amount, true)}</T>
                    </View>
                    <View style={{ height: 4, marginTop: 6, borderRadius: 2, backgroundColor: c.surface2 }}>
                      <View style={{ width: `${Math.min((t.amount / Math.max(sum.spent, 1)) * 100, 100)}%`, height: '100%', borderRadius: 2, backgroundColor: c.neg }} />
                    </View>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingTop: 22 }}>
            {FILTERS.map(([k, label]) => <Chip key={k} label={label} on={filter === k} onPress={() => setFilter(k)} />)}
          </ScrollView>

          {!txs ? <ActivityIndicator color={c.gold} style={{ marginTop: 24 }} /> : null}
          {days.map((d) => (
            <View key={d.date}>
              <T size={12} w={600} color={c.muted} style={{ paddingTop: 16, paddingHorizontal: 24, paddingBottom: 6 }}>{fmtDayMonth(new Date(`${d.date}T12:00:00`))}</T>
              <Card style={{ marginHorizontal: 16, paddingVertical: 4 }}>
                {d.items.map((t, i) => (
                  <FadeUp key={`${d.date}-${i}`} index={row++}>
                    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14 }}>
                      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name={ICONS[t.cat]} size={18} color={t.amount >= 0 ? c.pos : c.muted} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <T size={14} w={600} numberOfLines={1}>{t.name ?? 'Onbekend'}</T>
                        <T size={12} color={c.muted} numberOfLines={1} style={{ marginTop: 2 }}>{t.descr ?? t.account}</T>
                      </View>
                      <T size={14} w={600} num color={t.amount >= 0 ? c.pos : c.ink}>{signed(t.amount, true)}</T>
                    </View>
                  </FadeUp>
                ))}
              </Card>
            </View>
          ))}
          {txs && !days.length ? <T size={13} color={c.muted} style={{ paddingTop: 16, paddingHorizontal: 24 }}>Geen transacties in deze soort.</T> : null}
          <T size={12} lh={1.5} color={c.faint} style={{ paddingTop: 16, paddingHorizontal: 24, textAlign: 'center' }}>
            Uit je Rabobank-afschrift. Iets verkeerd ingedeeld? Op de server: python -m meridian bank tegenpartijen
          </T>
        </>
      ) : null}
    </ScrollView>
  );
}

function Stat({ label, value, color, divider }: { label: string; value: string; color: string; divider?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, minWidth: 0, padding: 14, borderLeftWidth: divider ? 1 : 0, borderLeftColor: c.line }}>
      <T size={11} color={c.muted}>{label}</T>
      <T size={15} w={700} num numberOfLines={1} adjustsFontSizeToFit color={color} style={{ marginTop: 4 }}>{value}</T>
    </View>
  );
}
