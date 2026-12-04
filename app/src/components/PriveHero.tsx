// Hero van Meridian Privé: je hele vermogen (beleggingen én bankgeld), groot en dun, met een gouden
// grafiek. Sleep over de grafiek voor een moment. De vergelijking met de markt staat bij Beleggingen.
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Line as SvgLine } from 'react-native-svg';
import { eur, num, pct, signedEur } from '../lib/format';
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
  const { total, dayChange, positions, live } = useData();
  const [period, setPeriod] = useState<Period>('1J');
  const [scrub, setScrub] = useState<number | null>(null);
  const anim = useCountUp();

  const series = useHeroSeries(period);
  const hasChart = series.pf.length >= 2;
  const i = hasChart ? scrubIndex(scrub, series.pf.length) : null;
  const value = i == null ? total * anim : series.pf[i];
  const [whole, cents] = num(value, 2).split(',');

  const start = hasChart ? series.pf[0] : null;
  const diff = start != null ? (i == null ? total : series.pf[i]) - start : dayChange;
  const base = start ?? (dayChange != null ? total - dayChange : 0);
  const word = i != null ? `op ${series.labels[i]}` : start != null ? PER[period].word : 'vandaag';
  // Vermogen is alles: beleggingen én bankgeld. Daarom hier geen S&P 500; die vergelijking staat
  // bij Beleggingen, waar alleen aandelen, ETF's en crypto meetellen.
  const sum = (test: (cat: string) => boolean) => positions.filter((p) => test(p.cat)).reduce((s, p) => s + p.value, 0);
  const investedNow = sum((k) => k === 'eq' || k === 'cr');
  const bankNow = sum((k) => k === 'cash');
  const otherNow = total - investedNow - bankNow;

  const lines = useMemo(() => [{ arr: series.pf, show: true, stroke: c.gold, width: 1.8 }], [series, c]);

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
      {i == null && total > 0 ? (
        <T size={12.5} num color={c.muted} style={{ marginTop: 8 }}>
          Belegd {privacy ? '••••' : eur(investedNow)} · bank {privacy ? '••••' : eur(bankNow)}
          {otherNow > 1 ? ` · overig ${privacy ? '••••' : eur(otherNow)}` : ''}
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
