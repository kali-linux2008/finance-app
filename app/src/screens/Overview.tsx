// Overzicht in de stijl van Meridian Privé: markten, vermogen met grafiek tegen de S&P 500,
// kerncijfers, je briefing, grootste posities, allocatie met doelstreepje, bronnen en je FIRE-doel.
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView as RNScrollView, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { CycleCard } from '../components/CycleCard';
import { Icon } from '../components/Icon';
import { ErrorBanner, greeting } from '../components/LiveStatus';
import { FadeUp } from '../components/motion';
import { Cap, PriveHero } from '../components/PriveHero';
import { T } from '../components/T';
import { UpdateBanner } from '../components/UpdateCard';
import { IconButton } from '../components/ui';
import { BOX3, TARGETS, type Category, type Outside, type Position } from '../data/sample';
import { getPerformance, getRebalance } from '../lib/api';
import { initials, MINUS, num, pct, share } from '../lib/format';
import { monthsToTarget, reachLabel } from '../lib/goals';
import { allocationVsTarget, briefing, metrics, type Metrics } from '../lib/metrics';
import { fundCosts, worstCase } from '../lib/risk';
import type { Targets } from '../lib/rebalance';
import { portfolioSeries, positionSeries } from '../lib/series';
import { useMoney } from '../hooks/useMoney';
import { useApp, useColors } from '../state/app';
import { useData } from '../state/data';
import type { Palette } from '../theme/tokens';

const YEAR_S = 365.25 * 86400;

/** Kerncijfers over het afgelopen jaar: voorbeeldreeks, of het tijdgewogen verloop (zonder inleg) van je server. */
function useYearMetrics(): Metrics | null {
  const { live, server, asOf } = useData();
  const [m, setM] = useState<Metrics | null>(null);
  useEffect(() => {
    if (!live || !server) return;
    let gone = false;
    getPerformance(server, '1J')
      .then(({ points, bench }) => {
        if (gone) return;
        const span = points.length > 1 ? (points[points.length - 1].t - points[0].t) / YEAR_S : 0;
        // Minder dan een maand verloop zegt nog niets over risico.
        setM(span >= 30 / 365 ? metrics(points.map((p) => p.v), bench.map((p) => p.v), (points.length - 1) / span) : null);
      })
      .catch(() => !gone && setM(null));
    return () => {
      gone = true;
    };
  }, [live, server, asOf]);
  return useMemo(() => {
    if (live) return m;
    const s = portfolioSeries('1J');
    return metrics(s.pf, s.sp, 52);
  }, [live, m]);
}

/** Je doelverdeling: voorbeeld, of wat je op de server bij Herbalanceren hebt ingesteld. */
function useTargets(): Targets | null {
  const { live, server } = useData();
  const [t, setT] = useState<Targets | null>(null);
  useEffect(() => {
    if (!live || !server) return;
    let gone = false;
    getRebalance(server).then((s) => !gone && setT(s.targets)).catch(() => {});
    return () => {
      gone = true;
    };
  }, [live, server]);
  return live ? t : TARGETS;
}

const dayPct = (p: Position) => p.dayChange ?? p.returns?.[0] ?? null;
const pp = (v: number) => (v >= 0 ? '+' : MINUS) + num(Math.abs(v), 1, 1);
const classColor = (c: Palette): Record<Category, string> => ({ eq: c.bench, cr: c.gold, cash: '#6E9F86', gold: '#F6E7C4' });

export function Overview() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { togglePrivacy, privacy, goTab } = useApp();
  const { money, signed } = useMoney();
  const { live, positions, total, invested, cost, sources, outside, loading, refresh, unseen, profile } = useData();
  const m = useYearMetrics();
  const targets = useTargets();

  const first = profile.name.split(' ')[0];
  const invest = useMemo(() => positions.filter((p) => p.cat !== 'cash').sort((a, b) => b.value - a.value), [positions]);
  const brief = targets && positions.length ? briefing(positions, targets, m?.alpha ?? null, 'S&P 500') : null;
  const alloc = targets && positions.length ? allocationVsTarget(positions, targets) : null;
  const worst = positions.length ? worstCase(positions) : null;
  const costs = fundCosts(positions);
  const fireMonths = monthsToTarget(total, profile.monthly, profile.returnPct, profile.fire);
  const firePct = profile.fire ? Math.min(total / profile.fire, 1) : 0;

  const cells: [string, string, string][] = [
    ['Rendement 1 jr', m?.ret != null ? pct(m.ret, 1) : '—', c.ink],
    ['vs. S&P 500', m?.alpha != null ? `${pp(m.alpha)} pp` : '—', c.gold],
    ['Sharpe', m?.sharpe != null ? num(m.sharpe, 2, 2) : '—', c.ink],
    ['Volatiliteit', m?.vol != null ? `${num(m.vol, 1, 1)}%` : '—', c.ink],
    ['Max. daling', m?.mdd != null ? `${num(m.mdd, 1, 1)}%` : '—', m?.mdd ? c.neg : c.ink],
    ['Ongerealiseerd', cost ? signed(invested - cost) : '—', !cost ? c.ink : invested >= cost ? c.pos : c.neg],
  ];

  let row = 0;
  const next = () => row++;

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 112 + insets.bottom }}
      showsVerticalScrollIndicator={false}
      refreshControl={live ? <RefreshControl refreshing={loading} onRefresh={() => refresh(true)} tintColor={c.gold} colors={[c.gold]} progressViewOffset={insets.top} /> : undefined}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10, paddingBottom: 10, paddingLeft: 22, paddingRight: 8 }}>
        <View style={{ gap: 3 }}>
          <T size={10.5} w={600} color={c.goldInk} style={{ letterSpacing: 10.5 * 0.2, textTransform: 'uppercase' }}>Meridian · Privé</T>
          <T size={13} color={c.muted}>{live ? `${greeting()}${first ? `, ${first}` : ''}` : 'Goedemiddag, Joris'}</T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <IconButton name={privacy ? 'visibility_off' : 'visibility'} label={privacy ? 'Bedragen tonen' : 'Bedragen verbergen'} onPress={togglePrivacy} />
          <IconButton name="search" label="Zoeken" onPress={() => router.push('/zoeken')} />
          <IconButton onPress={() => router.push('/meldingen')} label="Meldingen">
            <Icon name="notifications" />
            {!live || unseen ? <View style={{ position: 'absolute', top: 12, right: 12, width: 8, height: 8, borderRadius: 4, backgroundColor: c.gold }} /> : null}
          </IconButton>
          <IconButton onPress={() => router.push('/meer')} label="Meer en instellingen">
            <View style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: c.goldInk, alignItems: 'center', justifyContent: 'center' }}>
              <T serif size={14} color={c.gold}>{initials(profile.name)}</T>
            </View>
          </IconButton>
        </View>
      </View>

      {invest.length ? (
        <RNScrollView horizontal showsHorizontalScrollIndicator={false} style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.rule }} contentContainerStyle={{ gap: 22, paddingHorizontal: 22, paddingVertical: 10 }}>
          {invest.slice(0, 8).map((p) => {
            const d = dayPct(p);
            return (
              <Pressable key={p.id} onPress={() => router.push(`/positie/${p.id}`)} style={{ flexDirection: 'row', gap: 7 }}>
                <T size={12} w={600} color={c.muted}>{p.tk}</T>
                {p.price ? <T size={12} num>{num(p.price, 0, p.price < 100 ? 2 : 0)}</T> : null}
                {d != null ? <T size={12} num color={d >= 0 ? c.pos : c.neg}>{pct(d)}</T> : null}
              </Pressable>
            );
          })}
        </RNScrollView>
      ) : null}

      <View style={{ marginTop: 12 }}>
        <ErrorBanner />
        <UpdateBanner />
      </View>
      <PriveHero />

      <FadeUp index={next()} style={{ marginTop: 26, marginHorizontal: 22, flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderTopColor: c.rule }}>
        {cells.map(([label, value, color], i) => (
          <View key={label} style={{ width: '33.333%', paddingVertical: 14, paddingLeft: i % 3 ? 14 : 0, borderBottomWidth: 1, borderBottomColor: c.rule, borderLeftWidth: i % 3 ? 1 : 0, borderLeftColor: c.line, gap: 6 }}>
            <T size={11} color={c.muted} numberOfLines={1}>{label}</T>
            <T serif size={20} num color={color} numberOfLines={1} adjustsFontSizeToFit>{value}</T>
          </View>
        ))}
      </FadeUp>
      {live && m ? <T size={11} color={c.faint} style={{ marginTop: 8, marginHorizontal: 22 }}>Tijdgewogen over je beleggingen: je inleg telt niet mee als rendement.</T> : null}

      {brief ? (
        <FadeUp index={next()} style={{ marginTop: 30, marginHorizontal: 16, padding: 20, paddingTop: 22, borderRadius: 4, borderWidth: 1, borderColor: c.goldLine, backgroundImage: c.surfaceGrad }}>
          <Cap>{`Jouw briefing · ${new Date().getDate()} ${['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'][new Date().getMonth()]}`}</Cap>
          <T serif italic size={19} lh={1.45} style={{ marginTop: 14 }}>{brief.headline}</T>
          {brief.shift ? (
            <>
              <T size={13.5} lh={1.5} color={c.muted} style={{ marginTop: 12 }}>
                Herbalanceren verschuift ongeveer <T size={13.5} w={700} num>{money(brief.shift)}</T> van {brief.from} naar {brief.to}.
              </T>
              <Pressable onPress={() => router.push('/herbalanceren')} style={{ marginTop: 18, alignSelf: 'flex-start', height: 44, paddingHorizontal: 18, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundImage: c.btnBg, boxShadow: c.btnShadow }}>
                <T size={14} w={700} color={c.onAccent}>Bekijk voorstel</T>
                <Icon name="arrow_forward" size={18} color={c.onAccent} />
              </Pressable>
            </>
          ) : null}
        </FadeUp>
      ) : null}

      {worst ? (
        <FadeUp index={next()} style={{ marginTop: 16, marginHorizontal: 16, flexDirection: 'row', gap: 8 }}>
          <Tile label="Stresstest" sub={`${worst.scenario.name}, ${worst.scenario.when}`} value={pct(worst.result.changePct, 0)} color={c.neg} />
          <Tile label="Kosten" sub={`${num(costs.pctOfTotal, 2, 2)}% van je vermogen`} value={`${money(costs.yearly)}/jr`} color={c.ink} />
        </FadeUp>
      ) : null}

      <FadeUp index={next()} style={{ marginTop: 8 }}>
        <CycleCard />
      </FadeUp>

      {invest.length ? (
        <FadeUp index={next()} style={{ marginTop: 34, marginHorizontal: 22 }}>
          <Heading title="Grootste posities" link={`Alle ${positions.length}`} onLink={() => goTab('portfolio', { filter: 'Alles', group: 'cat' })} />
          <View style={{ flexDirection: 'row', marginTop: 14, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.rule }}>
            <T size={10.5} color={c.faint} style={{ flex: 1, letterSpacing: 0.8, textTransform: 'uppercase' }}>Positie</T>
            {!live ? <T size={10.5} color={c.faint} style={{ width: 58, letterSpacing: 0.8, textTransform: 'uppercase' }}>1 mnd</T> : null}
            <T size={10.5} color={c.faint} style={{ width: 96, textAlign: 'right', letterSpacing: 0.8, textTransform: 'uppercase' }}>Waarde</T>
          </View>
          {invest.slice(0, 5).map((p) => {
            const d = dayPct(p);
            const spark = !live && p.price && p.returns ? positionSeries(p.id, p.price, p.returns[2], '1M', p.cat === 'cr') : null;
            return (
              <Pressable key={p.id} onPress={() => router.push(`/positie/${p.id}`)} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: c.line }}>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <T size={15} w={600} numberOfLines={1}>{p.tk} <T size={13} color={c.muted}>{p.name}</T></T>
                  <T size={12} num color={c.faint}>{total ? `${share((p.value / total) * 100)} van totaal` : ' '}</T>
                </View>
                {spark ? <Spark arr={spark} color={p.returns![2] >= 0 ? c.pos : c.neg} /> : null}
                <View style={{ width: 96, alignItems: 'flex-end', gap: 3 }}>
                  <T size={15} w={700} num>{money(p.value)}</T>
                  {d != null ? <T size={12} w={600} num color={d >= 0 ? c.pos : c.neg}>{pct(d)}</T> : null}
                </View>
              </Pressable>
            );
          })}
        </FadeUp>
      ) : null}

      {alloc ? (
        <FadeUp index={next()} style={{ marginTop: 34, marginHorizontal: 22 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <T serif size={22}>Allocatie</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 2, height: 12, backgroundColor: c.ink }} />
              <T size={12} color={c.muted}>= jouw doel</T>
            </View>
          </View>
          <View style={{ marginTop: 16, gap: 18 }}>
            {alloc.filter((a) => a.value > 0 || a.target > 0).map((a) => (
              <Pressable key={a.cls} onPress={() => router.push('/herbalanceren')} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <T size={14} w={600}>{a.name}</T>
                  <T size={13} num color={c.muted}><T size={13} w={700} num>{share(a.pct)}</T> · doel {a.target}%</T>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.line }}>
                  <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(a.pct, 100)}%`, borderRadius: 3, backgroundColor: classColor(c)[a.cls] }} />
                  <View style={{ position: 'absolute', top: -4, width: 2, height: 14, left: `${Math.min(a.target, 99.5)}%`, backgroundColor: c.ink }} />
                </View>
              </Pressable>
            ))}
          </View>
        </FadeUp>
      ) : null}

      <FadeUp index={next()} style={{ marginTop: 34, marginHorizontal: 22 }}>
        <Heading title="Bronnen" link="Beheren" onLink={() => router.push('/server')} />
        <View style={{ marginTop: 10 }}>
          {sources.map((s) => {
            const bad = s.status === 'fout' || s.status === 'oud';
            return (
              <Pressable key={s.id} onPress={() => (live ? router.push('/server') : undefined)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: s.status === 'fout' ? c.neg : bad ? c.gold : c.pos }} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T size={15} w={600} numberOfLines={1}>{s.name}</T>
                  {bad || s.sub ? <T size={12} color={bad ? c.neg : c.muted} numberOfLines={1}>{s.status === 'fout' ? 'Koppeling mislukt' : s.status === 'oud' ? 'Laatst bekende stand' : s.sub}</T> : null}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T size={15} w={700} num>{s.status === 'fout' ? '—' : money(s.value)}</T>
                  {s.change != null && !bad ? <T size={12} num color={s.change >= 0 ? c.pos : c.neg}>{pct(s.change)}</T> : null}
                </View>
              </Pressable>
            );
          })}
          {live && !sources.length ? (
            <T size={13} color={c.muted} style={{ paddingVertical: 12 }}>Nog geen bronnen gekoppeld. Voeg ze toe op je server (zie docs/SERVER.md).</T>
          ) : null}
        </View>
      </FadeUp>

      <FadeUp index={next()} style={{ marginTop: 34, marginHorizontal: 16 }}>
        <Pressable onPress={() => goTab('goals')} style={{ padding: 20, borderRadius: 4, borderWidth: 1, borderColor: c.line, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Ring frac={firePct} color={c.gold} track={c.line} ink={c.ink} />
          <View style={{ flex: 1, gap: 4 }}>
            <Cap>Financieel vrij</Cap>
            <T serif size={20} style={{ textTransform: 'capitalize' }}>{reachLabel(fireMonths, live ? new Date() : new Date(2026, 9, 1))}</T>
            <T size={12.5} color={c.muted}>Doel {money(profile.fire)} · {money(profile.monthly)} p/m · {num(profile.returnPct, 0, 1)}% rendement</T>
          </View>
        </Pressable>
      </FadeUp>

      {outside ? <OutsideRow outside={outside} /> : null}

      {/* Box 3 rekent met je vermogen op 1 januari; dat weet de server pas na een jaarwisseling. */}
      {!live ? (
        <Pressable onPress={() => router.push('/inzichten')} style={{ marginTop: 12, marginHorizontal: 16, padding: 20, borderRadius: 4, borderWidth: 1, borderColor: c.line, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <T size={14} w={600}>Box 3 · schatting 2026</T>
            <T size={12} color={c.muted} style={{ marginTop: 2 }}>Vermogen 1 jan {money(BOX3.base)} · heffingsvrij {money(BOX3.free)}</T>
          </View>
          <T serif size={18} num>{privacy ? '••••' : `≈ ${money(BOX3.tax)}`}</T>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

/** Tegel naar Risico & kosten. */
function Tile({ label, sub, value, color }: { label: string; sub: string; value: string; color: string }) {
  const c = useColors();
  return (
    <Pressable onPress={() => router.push('/risico')} style={{ flex: 1, padding: 16, borderRadius: 4, borderWidth: 1, borderColor: c.line, gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T size={11} w={600} color={c.goldInk} style={{ letterSpacing: 11 * 0.16, textTransform: 'uppercase' }}>{label}</T>
        <Icon name="chevron_right" size={16} color={c.faint} />
      </View>
      <T serif size={22} num color={color} numberOfLines={1} adjustsFontSizeToFit>{value}</T>
      <T size={11.5} color={c.muted} numberOfLines={2}>{sub}</T>
    </Pressable>
  );
}

function Heading({ title, link, onLink }: { title: string; link?: string; onLink?: () => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <T serif size={22}>{title}</T>
      {link ? <T size={13} w={600} color={c.gold} onPress={onLink} suppressHighlighting>{link}</T> : null}
    </View>
  );
}

function Spark({ arr, color }: { arr: number[]; color: string }) {
  const mn = Math.min(...arr);
  const mx = Math.max(...arr);
  const d = arr.map((v, i) => `${i ? 'L' : 'M'}${((i / (arr.length - 1)) * 48 + 1).toFixed(1)} ${(20 - ((v - mn) / (mx - mn || 1)) * 18).toFixed(1)}`).join(' ');
  return (
    <Svg width={50} height={22} style={{ marginRight: 8 }}>
      <Path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function Ring({ frac, color, track, ink }: { frac: number; color: string; track: string; ink: string }) {
  const r = 28;
  const len = 2 * Math.PI * r;
  return (
    <View style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={`${Math.round(frac * 100)}% bereikt`}>
      <Svg width={64} height={64} style={{ position: 'absolute' }}>
        <Circle cx={32} cy={32} r={r} fill="none" stroke={track} strokeWidth={3} />
        <Circle cx={32} cy={32} r={r} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeDasharray={`${len * frac} ${len}`} transform="rotate(-90 32 32)" />
      </Svg>
      <T serif size={16} color={ink}>{Math.round(frac * 100)}%</T>
    </View>
  );
}

function OutsideRow({ outside }: { outside: Outside }) {
  const c = useColors();
  const { money } = useMoney();
  return (
    <View style={{ marginTop: 12, marginHorizontal: 16, padding: 20, borderRadius: 4, borderWidth: 1, borderColor: c.line, gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {outside.pension != null ? (
          <View style={{ flex: 1 }}>
            <T size={12} color={c.muted}>Pensioen · {outside.pensionName ?? 'pensioenfonds'}</T>
            <T serif size={20} num style={{ marginTop: 4 }}>{money(outside.pension)}</T>
          </View>
        ) : null}
        {outside.equity != null ? (
          <View style={{ flex: 1 }}>
            <T size={12} color={c.muted}>Overwaarde woning</T>
            <T serif size={20} num style={{ marginTop: 4 }}>{money(outside.equity)}</T>
          </View>
        ) : null}
      </View>
      <T size={12} color={c.faint}>
        {outside.woz != null ? `Buiten belegd vermogen · WOZ ${money(outside.woz)} − hypotheek ${money(outside.mortgage ?? 0)}` : 'Buiten belegd vermogen'}
      </T>
    </View>
  );
}
