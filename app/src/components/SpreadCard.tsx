// Spreiding: hoe goed je beleggingen verdeeld zijn. Een balk per positie, een score en de punten
// die het verschil maken, met uitleg als je erop tikt.
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { share } from '../lib/format';
import { spread, type SpreadLevel } from '../lib/spread';
import { useMoney } from '../hooks/useMoney';
import { useColors } from '../state/app';
import { useData } from '../state/data';
import { Card } from './Card';
import { GrowBar } from './motion';
import { T } from './T';

const LEVEL: Record<SpreadLevel, string> = { goed: 'Goed gespreid', redelijk: 'Redelijk gespreid', geconcentreerd: 'Geconcentreerd' };

export function SpreadCard() {
  const c = useColors();
  const { money } = useMoney();
  const { positions } = useData();
  const [open, setOpen] = useState<string | null>(null);
  const s = spread(positions);
  if (!s) return null;

  const tone = (l: SpreadLevel) => (l === 'goed' ? c.pos : l === 'redelijk' ? c.gold : c.neg);
  const shown = s.slices.slice(0, 5);
  const restPct = s.slices.slice(5).reduce((a, x) => a + x.pct, 0);

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <T serif size={22}>Spreiding</T>
        <T size={13} w={700} color={tone(s.level)}>{LEVEL[s.level]} · {s.score}/100</T>
      </View>
      <T serif italic size={16} lh={1.5} style={{ marginTop: 10 }}>{s.headline}</T>

      {/* Eén balk, opgedeeld per positie: hoe breder een stuk, hoe meer ervan afhangt. */}
      <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', marginTop: 16, gap: 2 }} accessibilityLabel="Verdeling van je beleggingen per positie">
        {shown.map((x) => <View key={x.tk} style={{ flex: x.pct, backgroundColor: tone(x.level) }} />)}
        {restPct > 0 ? <View style={{ flex: restPct, backgroundColor: c.line }} /> : null}
      </View>
      <View style={{ marginTop: 12, gap: 8 }}>
        {shown.map((x) => (
          <Pressable key={x.tk} onPress={() => router.push(`/positie/${x.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tone(x.level) }} />
            <T size={14} w={600} style={{ width: 52 }}>{x.tk}</T>
            <T size={12.5} color={c.muted} numberOfLines={1} style={{ flex: 1 }}>{x.broad ? 'breed fonds' : x.name}</T>
            <T size={13} num color={c.muted}>{money(x.value)}</T>
            <T size={14} w={700} num style={{ width: 52, textAlign: 'right' }}>{share(x.pct)}</T>
          </Pressable>
        ))}
        {restPct > 0 ? <T size={12} color={c.faint}>+ {s.slices.length - 5} kleinere posities · {share(restPct)}</T> : null}
        <View style={{ flexDirection: 'row', gap: 14, marginTop: 2 }}>
          {([['goed', 'prima'], ['redelijk', 'groot'], ['geconcentreerd', 'te groot']] as const).map(([l, label]) => (
            <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tone(l) }} />
              <T size={11} color={c.muted}>{label}</T>
            </View>
          ))}
        </View>
      </View>

      <View style={{ marginTop: 18, borderTopWidth: 1, borderTopColor: c.rule }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line }}>
          <T size={13} color={c.muted}>Aandelen &amp; ETF&apos;s / crypto</T>
          <T size={13} w={700} num>{share(s.stocksPct)} / {share(s.cryptoPct)}</T>
        </View>
        {s.checks.map((k) => (
          <Pressable key={k.id} onPress={() => setOpen(open === k.id ? null : k.id)} accessibilityRole="button" accessibilityState={{ expanded: open === k.id }}
            style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tone(k.level) }} />
              <T size={14} style={{ flex: 1 }}>{k.label}</T>
              <T size={14} w={700} num color={tone(k.level)}>{k.value}</T>
            </View>
            {open === k.id ? <T size={12.5} lh={1.5} color={c.muted} style={{ paddingLeft: 16 }}>{k.tip}</T> : null}
          </Pressable>
        ))}
      </View>
      <View style={{ marginTop: 12 }}>
        <GrowBar frac={s.score / 100} color={tone(s.level)} track={c.line} height={3} delay={300} />
      </View>
      <T size={11} lh={1.5} color={c.faint} style={{ marginTop: 8 }}>
        Over je beleggingen ({money(s.total)}). Een wereld- of S&P 500-ETF telt als veel posities tegelijk. Tik op een punt voor uitleg.
      </T>
    </Card>
  );
}
