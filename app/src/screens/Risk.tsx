// Risico & kosten: wat een crash met je vermogen en je FIRE-datum doet, hoe weerbaar je verdeling is,
// en wat je fondskosten je op lange termijn kosten.
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView as RNScrollView, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CycleCard } from '../components/CycleCard';
import { FadeUp, ScreenIn } from '../components/motion';
import { Cap } from '../components/PriveHero';
import { T } from '../components/T';
import { IconButton } from '../components/ui';
import { FEES_YTD } from '../data/sample';
import { useMoney } from '../hooks/useMoney';
import { num, pct } from '../lib/format';
import { monthsToTarget, reachLabel } from '../lib/goals';
import { costImpact, fireDelay, fundCosts, recoveryMonths, resilience, SCENARIOS, stress, type Level } from '../lib/risk';
import { useColors } from '../state/app';
import { useData } from '../state/data';

/** "3 jaar en 2 maanden" / "5 maanden" */
export function duration(m: number): string {
  if (m >= 720) return 'meer dan 60 jaar';
  const y = Math.floor(m / 12);
  const r = m % 12;
  const ys = y ? `${y} jaar` : '';
  const ms = r ? `${r} ${r === 1 ? 'maand' : 'maanden'}` : '';
  return [ys, ms].filter(Boolean).join(' en ') || 'direct';
}

export function Risk() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { money, signed } = useMoney();
  const { live, positions, total, profile } = useData();
  const [id, setId] = useState(SCENARIOS[0].id);

  const scenario = SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];
  const r = stress(positions, scenario);
  const from = live ? new Date() : new Date(2026, 9, 1);
  const fireNow = monthsToTarget(total, profile.monthly, profile.returnPct, profile.fire);
  const delay = fireDelay(r.before, r.after, profile.monthly, profile.returnPct, profile.fire);
  const back = recoveryMonths(r.after, r.before, profile.monthly, profile.returnPct);
  const res = resilience(positions, profile.buffer);
  const costs = fundCosts(positions);
  const impact = costImpact(total, profile.monthly, profile.returnPct, profile.fire, costs.pctOfTotal);
  const levelColor = (l: Level) => (l === 'sterk' ? c.pos : l === 'redelijk' ? c.gold : c.neg);
  const maxLoss = Math.max(...r.byClass.map((b) => Math.abs(b.change)), 1);

  return (
    <ScreenIn style={{ backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 4, height: 56 }}>
        <IconButton name="arrow_back" size={24} label="Terug" onPress={() => router.back()} />
        <T size={16} w={700} style={{ marginLeft: 4 }}>Risico, cyclus & kosten</T>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 + insets.bottom }} showsVerticalScrollIndicator={false}>
        {/* ---------- Marktcyclus ---------- */}
        <View style={{ paddingTop: 14 }}>
          <CycleCard full />
        </View>

        {/* ---------- Stresstest ---------- */}
        <View style={{ paddingHorizontal: 22, paddingTop: 36 }}>
          <Cap>Stresstest</Cap>
          <T serif italic size={19} lh={1.45} style={{ marginTop: 12 }}>
            Niemand weet wanneer de volgende crash komt. Wel wat hij met jouw vermogen doet.
          </T>
        </View>

        <RNScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 22, paddingTop: 18 }}>
          {SCENARIOS.map((s) => {
            const on = s.id === id;
            return (
              <Pressable key={s.id} onPress={() => setId(s.id)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={{ minHeight: 44, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 22, borderWidth: 1, borderColor: on ? c.gold : c.line, backgroundColor: on ? c.accentSoft : 'transparent', justifyContent: 'center' }}>
                <T size={13} w={700} color={on ? c.ink : c.muted}>{s.name}</T>
                <T size={11} color={c.muted}>{s.when}</T>
              </Pressable>
            );
          })}
        </RNScrollView>

        <FadeUp key={id} style={{ marginTop: 22, marginHorizontal: 22 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <T size={14} num color={c.muted}>{money(r.before)}</T>
            <T size={14} color={c.faint}>→</T>
            <T serif size={40} num>{money(r.after)}</T>
          </View>
          <T size={15} w={700} num color={r.change < 0 ? c.neg : c.pos} style={{ marginTop: 6 }}>
            {signed(r.change)} · {pct(r.changePct, 1)}
          </T>

          <View style={{ marginTop: 20, gap: 14 }}>
            {r.byClass.filter((b) => b.before > 0).map((b) => (
              <View key={b.cls} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T size={13} w={600}>{b.name}</T>
                  <T size={13} num color={b.change < 0 ? c.neg : b.change > 0 ? c.pos : c.muted}>{b.change ? signed(b.change) : 'geen verlies'}</T>
                </View>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: c.line }}>
                  <View style={{ width: `${(Math.abs(b.change) / maxLoss) * 100}%`, height: '100%', borderRadius: 2, backgroundColor: b.change < 0 ? c.neg : c.pos }} />
                </View>
              </View>
            ))}
          </View>

          <View style={{ marginTop: 22, flexDirection: 'row', borderTopWidth: 1, borderTopColor: c.rule }}>
            <View style={{ flex: 1, paddingVertical: 14, gap: 4 }}>
              <T size={11} color={c.muted}>Terug op dit niveau</T>
              <T serif size={18}>{back ? `na ${duration(back)}` : 'direct'}</T>
            </View>
            <View style={{ flex: 1, paddingVertical: 14, paddingLeft: 14, gap: 4, borderLeftWidth: 1, borderLeftColor: c.line }}>
              <T size={11} color={c.muted}>Financieel vrij</T>
              <T serif size={18}>{reachLabel(fireNow + delay, from)}</T>
              <T size={11} color={delay > 0 ? c.neg : c.muted}>{delay > 0 ? `${duration(delay)} later` : 'geen vertraging'}</T>
            </View>
          </View>
          <T size={12} lh={1.5} color={c.muted} style={{ marginTop: 4 }}>
            {scenario.note} Uitgaande van {money(profile.monthly)} per maand blijven inleggen en {num(profile.returnPct, 0, 1)}% rendement daarna.
          </T>
          <T size={12} lh={1.5} color={c.gold} style={{ marginTop: 10 }}>
            Wie in de crash verkoopt, maakt dit verlies blijvend. Wie blijft inleggen, koopt goedkoop bij.
          </T>
        </FadeUp>

        {/* ---------- Weerbaarheid ---------- */}
        <FadeUp index={1} style={{ marginTop: 36, marginHorizontal: 22 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Cap>Weerbaarheid</Cap>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
              <T serif size={28} num color={levelColor(res.level)}>{res.score}</T>
              <T size={12} color={c.muted}>/ 100 · {res.level}</T>
            </View>
          </View>
          <View style={{ marginTop: 12 }}>
            {res.checks.map((k) => (
              <View key={k.id} style={{ paddingVertical: 14, borderTopWidth: 1, borderTopColor: c.line, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: levelColor(k.level) }} />
                  <T size={14} w={600} style={{ flex: 1 }}>{k.label}</T>
                  <T size={13} w={700} num>{k.value}</T>
                </View>
                <T size={12} lh={1.5} color={c.muted} style={{ marginLeft: 18 }}>{k.why}</T>
              </View>
            ))}
          </View>
        </FadeUp>

        {/* ---------- Kosten ---------- */}
        <FadeUp index={2} style={{ marginTop: 36, marginHorizontal: 22 }}>
          <Cap>Kosten</Cap>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
            <T serif size={40} num>{money(costs.yearly)}</T>
            <T size={14} color={c.muted}>per jaar aan fondskosten · {num(costs.pctOfTotal, 2, 2)}% van je vermogen</T>
          </View>

          <View style={{ marginTop: 18, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: c.goldLine, backgroundImage: c.surfaceGrad, gap: 6 }}>
            <T size={11} color={c.muted}>Wat dat je kost tot je financieel vrij bent</T>
            <T serif size={26} num color={c.gold}>{money(impact.euros)}</T>
            <T size={13} lh={1.5} color={c.muted}>
              {impact.months > 0 ? `en ${duration(impact.months)} langer werken. ` : ''}Over 30 jaar scheelt het {money(impact.euros30)}: elke 0,1% kosten telt door, jaar na jaar.
            </T>
          </View>

          <View style={{ marginTop: 18 }}>
            <View style={{ flexDirection: 'row', paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.rule }}>
              <T size={10.5} color={c.faint} style={{ flex: 1, letterSpacing: 0.8, textTransform: 'uppercase' }}>Fonds</T>
              <T size={10.5} color={c.faint} style={{ width: 60, textAlign: 'right', letterSpacing: 0.8, textTransform: 'uppercase' }}>TER</T>
              <T size={10.5} color={c.faint} style={{ width: 80, textAlign: 'right', letterSpacing: 0.8, textTransform: 'uppercase' }}>Per jaar</T>
            </View>
            {costs.funds.map((f) => (
              <View key={f.tk} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T size={14} w={600}>{f.tk}</T>
                  <T size={12} color={c.muted} numberOfLines={1}>{f.name} · {money(f.value)}</T>
                </View>
                <T size={13} num style={{ width: 60, textAlign: 'right' }}>{num(f.ter, 2, 2)}%</T>
                <T size={13} w={700} num style={{ width: 80, textAlign: 'right' }}>{money(f.yearly)}</T>
              </View>
            ))}
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line }}>
              <View style={{ flex: 1 }}>
                <T size={14} w={600}>Transactie- en valutakosten</T>
                <T size={12} color={c.muted}>{live ? 'Nog niet bijgehouden door je server' : 'Dit jaar tot nu toe'}</T>
              </View>
              <T size={13} w={700} num style={{ width: 80, textAlign: 'right' }}>{live ? '—' : money(FEES_YTD)}</T>
            </View>
          </View>
          {costs.unknown.length ? (
            <T size={12} lh={1.5} color={c.muted} style={{ marginTop: 10 }}>
              Kosten onbekend voor {costs.unknown.join(', ')}; die tellen nog niet mee.
            </T>
          ) : null}
          <T size={12} lh={1.5} color={c.muted} style={{ marginTop: 10 }}>
            Losse aandelen en crypto hebben geen fondskosten. TER volgens de fondsaanbieder; die kan per jaar iets veranderen.
          </T>
        </FadeUp>
      </ScrollView>
    </ScreenIn>
  );
}
