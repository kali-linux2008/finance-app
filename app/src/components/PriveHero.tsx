// Hero van Meridian Privé: groot, dun bedrag zonder kaart, gouden grafiek met de S&P 500 als
// stippellijn, en hoeveel je voor of achter ligt op de markt. Sleep over de grafiek voor een moment.
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Line as SvgLine } from 'react-native-svg';
import { getPerformance } from '../lib/api';
import { MINUS, num, pct, signedEur } from '../lib/format';
import { totalReturn } from '../lib/metrics';
import { PER, PERIODS, type Period } from '../lib/series';
import { useApp, useColors } from '../state/app';
import { useData } from '../state/data';
import { useHeroSeries } from './Hero';
import { Icon } from './Icon';
import { LineChart, scrubIndex } from './LineChart';
import { useCountUp } from './motion';
import { T } from './T';

const LABEL: Partial<Record<Period, string>> = { Alles: 'Max' };

/** Klein kopje in hoofdletters met een gouden streepje ervoor. */
export function Cap({ children, color }: { children: string; color?: string }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ width: 18, height: 1, backgroundColor: color ?? c.goldInk }} />
      <T size={10.5} w={600} color={color ?? c.goldInk} style={{ letterSpacing: 10.5 * 0.2, textTransform: 'uppercase' }}>{children}</T>
    </View>
  );
}

export function PriveHero() {
  const c = useColors();
  const { privacy } = useApp();
  const { total, dayChange, live, server, asOf } = useData();
  const [period, setPeriod] = useState<Period>('1J');
  const [scrub, setScrub] = useState<number | null>(null);
  const anim = useCountUp();

  const series = useHeroSeries(period);
  const hasChart = series.pf.length >= 2;
  const hasBench = series.benchmarks && series.sp.length === series.pf.length;
  const i = hasChart ? scrubIndex(scrub, series.pf.length) : null;
  const value = i == null ? total * anim : series.pf[i];
  const [whole, cents] = num(value, 2).split(',');

  const start = hasChart ? series.pf[0] : null;
  const diff = start != null ? (i == null ? total : series.pf[i]) - start : dayChange;
  const base = start ?? (dayChange != null ? total - dayChange : 0);
  const word = i != null ? `op ${series.labels[i]}` : start != null ? PER[period].word : 'vandaag';
  const ret = hasChart ? totalReturn(series.pf.slice(0, (i ?? series.pf.length - 1) + 1)) : null;
  const benchRet = hasBench ? totalReturn(series.sp.slice(0, (i ?? series.sp.length - 1) + 1)) : null;
  // Echte data: tijdgewogen rendement (zonder inleg) tegenover de S&P 500, van je server.
  const [liveAlpha, setLiveAlpha] = useState<{ period: Period; v: number | null } | null>(null);
  useEffect(() => {
    if (!live || !server) return;
    let gone = false;
    getPerformance(server, period)
      .then((p) => !gone && setLiveAlpha({ period, v: p.twr != null && p.benchTwr != null ? p.twr - p.benchTwr : null }))
      .catch(() => !gone && setLiveAlpha({ period, v: null }));
    return () => {
      gone = true;
    };
  }, [live, server, period, asOf]);
  const alpha = live ? (i == null && liveAlpha?.period === period ? liveAlpha.v : null) : ret != null && benchRet != null ? ret - benchRet : null;

  const lines = useMemo(() => [
    { arr: series.pf, show: true, stroke: c.gold, width: 1.8 },
    { arr: series.sp, show: hasBench, stroke: c.bench, width: 1.4, dash: '3 4', opacity: 0.75 },
  ], [series, hasBench, c]);

  return (
    <View style={{ paddingTop: 28, paddingHorizontal: 22 }}>
      <Cap>{i == null ? 'Vermogen' : `Waarde op ${series.labels[i]}`}</Cap>

      <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: 14 }}>
        <T serif size={26} color={c.goldInk} style={{ marginTop: 8, marginRight: 6 }}>€</T>
        <T serif size={64} lh={1.05} num color={c.ink} numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, letterSpacing: -1 }}>
          {privacy ? '••••••' : whole}
        </T>
        {privacy ? null : <T serif size={26} num color={c.muted} style={{ marginTop: 8 }}>,{cents}</T>}
      </View>

      {diff != null ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, rowGap: 4, marginTop: 14 }}>
          <T size={14} w={700} num color={diff >= 0 ? c.pos : c.neg}>
            {privacy ? '••••' : `${signedEur(diff)} · ${pct(base ? (diff / base) * 100 : 0)}`}
          </T>
          <T size={14} color={c.muted}>{word}</T>
        </View>
      ) : null}
      {alpha != null ? (
        <T size={13} num color={c.muted} style={{ marginTop: 6 }}>
          vs. S&P 500{' '}
          <T size={13} w={700} num color={c.gold}>{(alpha >= 0 ? '+' : MINUS) + num(Math.abs(alpha), 1, 1)} pp</T>
        </T>
      ) : null}

      <View style={{ marginTop: 22 }}>
        {hasChart ? (
          <LineChart
            lines={lines}
            labels={series.labels}
            height={170}
            scrub={scrub}
            onScrub={setScrub}
            areaFill={c.gold}
            areaOpacity={0.09}
            axisColor={c.faint}
            scrubLine={c.goldLine}
            dot={{ color: c.bg, border: c.gold }}
            endDot={{ color: c.gold, halo: c.accentSoft }}
            revealKey={period}
          />
        ) : (
          <View style={{ height: 170 + 8 + 15, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Icon name="insights" size={22} color={c.muted} />
            <T size={13} color={c.muted} style={{ textAlign: 'center' }}>
              {live ? 'Je server houdt vanaf nu het verloop bij.\nDe grafiek vult zich vanzelf.' : ''}
            </T>
          </View>
        )}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12 }}>
        <Legend color={c.gold} label="Jouw vermogen" />
        {hasBench ? <Legend color={c.bench} dash="3 3" label="S&P 500" /> : null}
        <View style={{ flex: 1 }} />
        <Icon name="swipe" size={16} color={c.faint} />
      </View>

      <View accessibilityRole="tablist" style={{ flexDirection: 'row', marginTop: 14, borderBottomWidth: 1, borderBottomColor: c.line }}>
        {PERIODS.map((p) => {
          const on = p === period;
          return (
            <Pressable
              key={p}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => { setPeriod(p); setScrub(null); }}
              style={{ flex: 1, height: 44, alignItems: 'center', justifyContent: 'center', marginBottom: -1, borderBottomWidth: 2, borderBottomColor: on ? c.gold : 'transparent' }}
            >
              <T size={13} w={700} color={on ? c.ink : c.faint}>{LABEL[p] ?? p}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Legend({ color, label, dash }: { color: string; label: string; dash?: string }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Svg width={14} height={2}>
        <SvgLine x1={0} y1={1} x2={14} y2={1} stroke={color} strokeWidth={2} strokeDasharray={dash} />
      </Svg>
      <T size={11.5} color={c.muted}>{label}</T>
    </View>
  );
}
