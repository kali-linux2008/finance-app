// Vermogenskaart van Meridian Privé: de blauwe kaart met gouden lijst op zwart. Je hele vermogen
// (beleggingen, bank en overig), het verloop, en in één balk waar het zit. Sleep over de grafiek
// voor een moment. De vergelijking met de markt staat bij Beleggingen: bankgeld is geen belegging.
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { EURO, eur, num, pct, share, signedEur } from '../lib/format';
import { PER, PERIODS, type Period } from '../lib/series';
import { wealth } from '../lib/wealth';
import { useApp, useColors } from '../state/app';
import { useData } from '../state/data';
import { hero } from '../theme/tokens';
import { HeroFrame, useHeroSeries } from './Hero';
import { Icon } from './Icon';
import { LineChart, scrubIndex } from './LineChart';
import { GrowBar, useCountUp } from './motion';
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

/** Kleuren van de verdeling op de blauwe kaart. */
const PART = { invest: hero.amount, bank: '#8EA2F0', other: '#7FD1A0' };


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
  const word = i != null ? 't.o.v. start' : start != null ? PER[period].word : 'vandaag';
  const dayPct = dayChange != null && total - dayChange > 0 ? (dayChange / (total - dayChange)) * 100 : null;

  // Waar je vermogen zit. Beleggen en cash zijn echt iets anders: belegd geld beweegt met de markt,
  // cash (bank, sparen en vrij saldo bij je broker) niet.
  const w = wealth(positions);
  const parts = [
    { key: 'invest', label: 'Belegd', value: w.invested, color: PART.invest },
    { key: 'cash', label: 'Cash', value: w.cash, color: PART.bank },
    { key: 'other', label: 'Goud & overig', value: w.other, color: PART.other },
  ].filter((p) => p.value > 0.5);

  const lines = useMemo(() => [{ arr: series.pf, show: true, stroke: '#FFFFFF', width: 2 }], [series]);
  const hide = (s: string) => (privacy ? '••••' : s);

  return (
    <HeroFrame>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Cap color={hero.label}>{i == null ? 'Vermogen' : 'Waarde op'}</Cap>
        <T size={11} w={600} color={hero.label} style={{ letterSpacing: 0.6, textTransform: 'uppercase' }}>{i == null ? 'EUR' : series.labels[i]}</T>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: 14 }} accessibilityLabel={privacy ? 'Bedrag verborgen' : `Vermogen ${eur(value, true)}`}>
        <T serif size={24} color={hero.cents} style={{ marginTop: 9, marginRight: 6 }}>{EURO.trim()}</T>
        <T serif size={52} lh={1.05} num color={hero.amount} numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, letterSpacing: -0.8 }}>
          {privacy ? '••••••' : whole}
        </T>
        {privacy ? null : <T serif size={24} num color={hero.cents} style={{ marginTop: 9 }}>,{cents}</T>}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 }}>
        {diff != null ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' }}>
            <Icon name={diff >= 0 ? 'north_east' : 'south_east'} size={15} color="#FFFFFF" />
            <T size={13} w={600} num color="#FFFFFF">
              {privacy ? `•••• ${word}` : `${signedEur(diff)} · ${pct(base ? (diff / base) * 100 : 0)} ${word}`}
            </T>
          </View>
        ) : null}
        {i == null && dayPct != null && start != null ? (
          <T size={12.5} num color={c.heroMuted}>vandaag {pct(dayPct)}</T>
        ) : null}
      </View>

      <View style={{ marginTop: 20 }}>
        {hasChart ? (
          <LineChart
            lines={lines}
            labels={series.labels}
            height={130}
            scrub={scrub}
            onScrub={setScrub}
            areaFill="#FFFFFF"
            areaOpacity={0.08}
            axisColor={c.heroMuted}
            scrubLine="rgba(255,255,255,0.6)"
            dot={{ color: '#FFFFFF' }}
            endDot={{ color: '#FFFFFF', halo: 'rgba(255,255,255,0.22)' }}
            revealKey={period}
          />
        ) : (
          <View style={{ height: 130 + 8 + 15, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Icon name="insights" size={22} color={c.heroMuted} />
            <T size={13} color={c.heroMuted} style={{ textAlign: 'center' }}>
              {live ? 'Je server houdt vanaf nu het verloop bij.\nDe grafiek vult zich vanzelf.' : ''}
            </T>
          </View>
        )}
      </View>

      <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 4, marginTop: 14, padding: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.24)' }}>
        {PERIODS.map((p) => {
          const on = p === period;
          return (
            <Pressable
              key={p}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => { setPeriod(p); setScrub(null); }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 32, borderRadius: 999, backgroundColor: on ? hero.chipOn : 'transparent' }}
            >
              <T size={12.5} w={on ? 700 : 500} color={on ? hero.chipOnInk : c.heroMuted}>{LABEL[p] ?? p}</T>
            </Pressable>
          );
        })}
      </View>

      {/* Waar je geld zit: één balk, met daaronder de bedragen. */}
      {w.total > 0 && parts.length > 1 ? (
        <View style={{ marginTop: 18, paddingTop: 16, borderTopWidth: 1, borderTopColor: 'rgba(217,188,130,0.18)' }}>
          <View style={{ flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', gap: 2 }} accessibilityLabel="Verdeling van je vermogen">
            {parts.map((p, k) => (
              <View key={p.key} style={{ flex: p.value }}>
                <GrowBar frac={1} color={p.color} track="transparent" height={6} delay={350 + k * 120} />
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', marginTop: 12 }}>
            {parts.map((p, k) => (
              <View key={p.key} style={{ flex: 1, minWidth: 0, paddingLeft: k ? 10 : 0, gap: 3 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.color }} />
                  <T size={11} color={c.heroMuted} numberOfLines={1}>{p.label}</T>
                </View>
                <T size={14} w={700} num color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit>{hide(eur(p.value))}</T>
                <T size={11} num color={c.heroMuted}>{share((p.value / w.total) * 100)}</T>
              </View>
            ))}
          </View>
          {w.brokerCash > 1 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.22)' }}>
              <Icon name="savings" size={16} color={PART.bank} />
              <T size={12} lh={1.4} color={c.heroMuted} style={{ flex: 1 }}>
                Waarvan <T size={12} w={700} num color="#FFFFFF">{hide(eur(w.brokerCash))}</T> vrij bij je broker: nog niet belegd.
              </T>
            </View>
          ) : null}
        </View>
      ) : null}
    </HeroFrame>
  );
}
