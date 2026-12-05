// Beleggingen tegenover de S&P 500: alleen aandelen, ETF's en crypto, gemeten zonder je inleg.
// Cash doet hier bewust niet mee, ook niet het vrije saldo bij je broker: dat is (nog) geen belegging.
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { getPerformance } from '../lib/api';
import { MINUS, num } from '../lib/format';
import { totalReturn } from '../lib/metrics';
import { investSeries, PER, type Period } from '../lib/series';
import { wealth } from '../lib/wealth';
import { useMoney } from '../hooks/useMoney';
import { useColors } from '../state/app';
import { useData } from '../state/data';
import { LineChart, scrubIndex } from './LineChart';
import { Card } from './Card';
import { Cap } from './PriveHero';
import { T } from './T';

const PERIODS: [Period, string][] = [['1M', '1M'], ['1J', '1J'], ['Alles', 'Max']];

type Data = { inv: number[]; sp: number[]; labels: string[]; annual: number | null; years: number };

const YEAR_MS = 365.25 * 864e5;

function useInvestData(period: Period): Data | null {
  const { live, server, asOf } = useData();
  const [got, setGot] = useState<{ period: Period; d: Data | null } | null>(null);
  useEffect(() => {
    if (!live || !server) return;
    let gone = false;
    getPerformance(server, period)
      .then((p) => {
        if (gone) return;
        const ok = p.points.length >= 2;
        setGot({
          period,
          d: ok ? {
            inv: p.points.map((x) => x.v),
            sp: p.bench.length === p.points.length ? p.bench.map((x) => x.v) : [],
            labels: p.points.map((x) => PER[period].label(new Date(x.t * 1000))),
            annual: p.annual, years: p.years,
          } : null,
        });
      })
      .catch(() => !gone && setGot({ period, d: null }));
    return () => {
      gone = true;
    };
  }, [live, server, period, asOf]);
  if (!live) {
    const s = investSeries(period);
    const years = ((PER[period].n - 1) * PER[period].step) / YEAR_MS;
    const growth = s.inv[s.inv.length - 1] / s.inv[0];
    return { ...s, years, annual: years >= 0.5 ? (growth ** (1 / years) - 1) * 100 : null };
  }
  return got?.period === period ? got.d : null;
}

const signedPct = (v: number) => `${v >= 0 ? '+' : MINUS}${num(Math.abs(v), 1, 1)}%`;

export function InvestCard() {
  const c = useColors();
  const { money } = useMoney();
  const { positions, live } = useData();
  const [period, setPeriod] = useState<Period>('1J');
  const [scrub, setScrub] = useState<number | null>(null);
  const d = useInvestData(period);

  const mine = positions.filter((p) => p.cat === 'eq' || p.cat === 'cr');
  const { brokerCash } = wealth(positions);
  const value = mine.reduce((s, p) => s + p.value, 0);
  // Winst op wat je erin stopte, alleen over posities waarvan de aankoopprijs bekend is.
  const known = mine.filter((p) => p.cost);
  const gain = known.length ? known.reduce((s, p) => s + p.value - (p.cost ?? 0), 0) : null;
  // Waar de aankoopprijs onbekend is (vaak crypto), zeggen we eerlijk dat die niet meetelt.
  const unknown = mine.filter((p) => !p.cost);
  const missing = !unknown.length ? '' : unknown.every((p) => p.cat === 'cr') ? 'crypto' : unknown.length === 1 ? unknown[0].tk : `${unknown.length} posities`;
  const hasBench = !!d && d.sp.length === d.inv.length && d.sp.length > 1;
  const i = d ? scrubIndex(scrub, d.inv.length) : null;
  const upto = (arr: number[]) => arr.slice(0, (i ?? arr.length - 1) + 1);
  const ret = d && d.inv.length > 1 ? totalReturn(upto(d.inv)) : null;
  const bench = hasBench ? totalReturn(upto(d!.sp)) : null;
  const diff = ret != null && bench != null ? ret - bench : null;

  const lines = useMemo(() => [
    { arr: d?.inv ?? [], show: true, stroke: c.gold, width: 1.8 },
    { arr: d?.sp ?? [], show: hasBench, stroke: c.bench, width: 1.4, dash: '3 4', opacity: 0.8 },
  ], [d, hasBench, c]);

  if (!value) return null;
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Cap>Beleggingen</Cap>
        <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="tablist">
          {PERIODS.map(([p, label]) => {
            const on = p === period;
            return (
              <Pressable key={p} onPress={() => { setPeriod(p); setScrub(null); }} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={{ minWidth: 40, height: 30, paddingHorizontal: 8, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accentSoft : 'transparent', borderWidth: 1, borderColor: on ? c.goldLine : 'transparent' }}>
                <T size={12} w={on ? 700 : 500} color={on ? c.ink : c.muted}>{label}</T>
              </Pressable>
            );
          })}
        </View>
      </View>

      <T serif size={30} num style={{ marginTop: 12 }}>{money(value)}</T>
      <T size={12.5} color={c.muted} style={{ marginTop: 4 }}>
        Aandelen, ETF&apos;s en crypto
        {gain != null ? <T size={12.5} w={700} num color={gain >= 0 ? c.pos : c.neg}>{`  ·  ${gain >= 0 ? '+' : MINUS}${money(Math.abs(gain))} ${gain >= 0 ? 'winst' : 'verlies'}${missing ? ` (zonder ${missing})` : ''}`}</T> : null}
      </T>

      {brokerCash > 1 ? (
        <T size={12} color={c.faint} style={{ marginTop: 4 }}>
          Plus {money(brokerCash)} cash bij je broker. Dat is nog niet belegd en telt hier niet mee.
        </T>
      ) : null}

      <View style={{ flexDirection: 'row', marginTop: 16, borderTopWidth: 1, borderTopColor: c.rule }}>
        <Stat label={i != null && d ? `Jij t/m ${d.labels[i]}` : 'Jouw rendement'} value={ret != null ? signedPct(ret) : '—'} color={ret == null ? c.ink : ret >= 0 ? c.pos : c.neg} />
        <Stat label="S&P 500" value={bench != null ? signedPct(bench) : '—'} color={c.bench} divider />
        <Stat label={diff == null ? 'Verschil' : diff >= 0 ? 'Voorsprong' : 'Achterstand'} value={diff != null ? `${diff >= 0 ? '+' : MINUS}${num(Math.abs(diff), 1, 1)} pp` : '—'} color={c.gold} divider />
      </View>

      {/* Over meerdere jaren zegt het gemiddelde per jaar meer dan het totaal. */}
      {d && i == null && d.annual != null && d.years >= 1 ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 6, marginTop: 12 }}>
          <T size={12.5} color={c.muted}>Gemiddeld per jaar over {num(d.years, 0, 1)} jaar:</T>
          <T size={12.5} w={700} num color={d.annual >= 0 ? c.pos : c.neg}>{signedPct(d.annual)}</T>
          {hasBench ? (
            <T size={12.5} num color={c.muted}>· S&amp;P 500 {signedPct(((d.sp[d.sp.length - 1] / d.sp[0]) ** (1 / d.years) - 1) * 100)}</T>
          ) : null}
        </View>
      ) : null}

      {d && d.inv.length > 1 ? (
        <View style={{ marginTop: 16 }}>
          <LineChart
            lines={lines}
            labels={d.labels}
            height={120}
            scrub={scrub}
            onScrub={setScrub}
            areaFill={c.gold}
            areaOpacity={0.07}
            axisColor={c.faint}
            scrubLine={c.goldLine}
            dot={{ color: c.bg, border: c.gold }}
            revealKey={period}
          />
          <View style={{ flexDirection: 'row', gap: 16, marginTop: 10 }}>
            <Legend color={c.gold} label="Jouw beleggingen" />
            {hasBench ? <Legend color={c.bench} label="S&P 500" dashed /> : null}
          </View>
        </View>
      ) : (
        <T size={12.5} lh={1.5} color={c.muted} style={{ marginTop: 14 }}>
          {live ? 'Je server houdt vanaf nu bij hoe je beleggingen het doen. Na een paar dagen verschijnt hier de vergelijking.' : ''}
        </T>
      )}
      <T size={11} lh={1.5} color={c.faint} style={{ marginTop: 12 }}>
        Gemeten over wat echt belegd is en zonder je inleg, zoals fondsbeheerders dat doen. Cash telt niet mee: niet op de bank en niet bij je broker.
      </T>
    </Card>
  );
}

function Stat({ label, value, color, divider }: { label: string; value: string; color: string; divider?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, minWidth: 0, paddingTop: 12, paddingLeft: divider ? 12 : 0, borderLeftWidth: divider ? 1 : 0, borderLeftColor: c.line, gap: 4 }}>
      <T size={11} color={c.muted} numberOfLines={1}>{label}</T>
      <T serif size={19} num color={color} numberOfLines={1} adjustsFontSizeToFit>{value}</T>
    </View>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 16, height: 0, borderTopWidth: 2, borderTopColor: color, borderStyle: dashed ? 'dashed' : 'solid' }} />
      <T size={11} color={c.muted}>{label}</T>
    </View>
  );
}
