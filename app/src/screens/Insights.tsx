// Inzichten & allocatie: verdeling naar klasse, bron en valuta, hoe geconcentreerd je bent,
// en Box 3 (vermogen op 1 januari en, als de tarieven op de server staan, een schatting).
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenIn } from '../components/motion';
import { T } from '../components/T';
import { Card, GoldCaption, IconButton } from '../components/ui';
import { BOX3 } from '../data/sample';
import { useMoney } from '../hooks/useMoney';
import { getBox3, type Box3State } from '../lib/api';
import { eur, num, share } from '../lib/format';
import { insights, type Slice } from '../lib/insights';
import { useColors } from '../state/app';
import { useData } from '../state/data';

const COLORS = ['#6C80E0', '#C9A15A', '#7E9C8A', '#A08A62', '#B07AA1', '#5FA8A0', '#8A8A8A'];

export function Insights() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { money } = useMoney();
  const { live, server, positions } = useData();
  const i = insights(positions);
  const [box3, setBox3] = useState<Box3State | null>(null);
  const [box3Error, setBox3Error] = useState<string | null>(null);

  useEffect(() => {
    if (!live || !server) return;
    getBox3(server).then(setBox3).catch((e) => setBox3Error((e as Error).message));
  }, [live, server]);

  return (
    <ScreenIn style={{ backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 4, height: 56 }}>
        <IconButton name="arrow_back" size={24} onPress={() => router.back()} />
        <T size={16} w={700} style={{ marginLeft: 4 }}>Inzichten & allocatie</T>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} showsVerticalScrollIndicator={false}>
        <Breakdown title="Per klasse" items={i.byClass} money={money} />
        <Breakdown title="Per bron" items={i.bySource} money={money} />
        <Breakdown title="Per valuta" items={i.byCurrency} money={money} note="Aandelen in dollars bewegen ook mee met de koers van de dollar." />

        <View style={{ paddingTop: 26, paddingHorizontal: 24, paddingBottom: 10 }}>
          <GoldCaption>Spreiding</GoldCaption>
        </View>
        <Card style={{ marginHorizontal: 16, padding: 16, gap: 10 }}>
          <T size={14} lh={1.5}>
            {i.count
              ? `Je top ${Math.min(5, i.count)} is ${share(i.top5)} van wat je belegd hebt (${i.count} ${i.count === 1 ? 'belegging' : 'beleggingen'}).`
              : 'Nog geen aandelen of crypto.'}
          </T>
          {i.top.map((p) => (
            <View key={p.tk}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T size={13}>{`${p.tk} · ${p.name}`}</T>
                <T size={13} w={600} num>{share(p.pct)}</T>
              </View>
              <View style={{ height: 4, marginTop: 4, borderRadius: 2, backgroundColor: c.surface2 }}>
                <View style={{ width: `${Math.min(p.pct, 100)}%`, height: '100%', borderRadius: 2, backgroundColor: c.accent }} />
              </View>
            </View>
          ))}
          {i.top[0] && i.top[0].pct > 40 ? (
            <T size={12} lh={1.45} color={c.neg}>{`${i.top[0].tk} is meer dan 40% van je beleggingen. Een grote daling daarvan raakt je hard.`}</T>
          ) : null}
        </Card>

        <View style={{ paddingTop: 26, paddingHorizontal: 24, paddingBottom: 10 }}>
          <GoldCaption>Box 3</GoldCaption>
        </View>
        <Card style={{ marginHorizontal: 16, padding: 16, gap: 8 }}>
          {!live ? (
            <>
              <Line k="Vermogen op 1 januari" v={money(BOX3.base)} />
              <Line k="Heffingsvrij" v={eur(BOX3.free)} />
              <Line k="Geschatte belasting" v={`≈ ${eur(BOX3.tax)}`} strong />
            </>
          ) : box3Error ? (
            <T size={13} color={c.neg}>{box3Error}</T>
          ) : !box3 ? (
            <T size={13} color={c.muted}>Laden…</T>
          ) : (
            <>
              {box3.peil ? (
                <>
                  <Line k={`Vermogen op 1 januari ${box3.year}`} v={money(box3.peil.total)} strong />
                  {box3.peil.bank != null ? <Line k="Banktegoeden" v={money(box3.peil.bank)} /> : null}
                  {box3.peil.other != null ? <Line k="Overige bezittingen" v={money(box3.peil.other ?? 0)} /> : null}
                  {box3.peil.splitGuessed ? <T size={12} color={c.muted}>Verdeling geschat zoals je vermogen nu verdeeld is.</T> : null}
                </>
              ) : (
                <T size={13} lh={1.5} color={c.muted}>{`Je vermogen op 1 januari ${box3.year} is niet bekend. De server legt het vanaf nu elk jaar op 1 januari vast.`}</T>
              )}
              {box3.params && box3.estimate ? (
                <>
                  <View style={{ height: 1, backgroundColor: c.line, marginVertical: 4 }} />
                  <Line k="Heffingsvrij vermogen" v={eur(box3.params.free)} />
                  <Line k="Belastbaar" v={money(box3.estimate.belastbaar)} />
                  <Line k={`Rendement ${num(box3.estimate.effectief, 2, 2)}% × tarief ${num(box3.params.rate, 0, 1)}%`} v="" />
                  <Line k="Geschatte Box 3-belasting" v={`≈ ${money(box3.estimate.belasting, true)}`} strong />
                </>
              ) : (
                <T size={12} lh={1.5} color={c.muted}>
                  {`Voor een schatting heeft de server de tarieven van ${box3.year} nodig (van belastingdienst.nl): python -m meridian box3 tarieven ${box3.year} heffingsvrij … sparen … overig … tarief …`}
                </T>
              )}
            </>
          )}
          <T size={11} lh={1.45} color={c.faint}>Een schatting, geen aangifte. De regels voor Box 3 veranderen; controleer de cijfers bij de Belastingdienst.</T>
        </Card>
      </ScrollView>
    </ScreenIn>
  );
}

function Breakdown({ title, items, money, note }: { title: string; items: Slice[]; money: (v: number) => string; note?: string }) {
  const c = useColors();
  return (
    <>
      <View style={{ paddingTop: 22, paddingHorizontal: 24, paddingBottom: 10 }}>
        <GoldCaption>{title}</GoldCaption>
      </View>
      <Card style={{ marginHorizontal: 16, padding: 16, gap: 10 }}>
        <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: c.surface2 }}>
          {items.map((s, i) => <View key={s.label} style={{ width: `${s.pct}%`, backgroundColor: COLORS[i % COLORS.length] }} />)}
        </View>
        {items.map((s, i) => (
          <View key={s.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS[i % COLORS.length] }} />
            <T size={14} style={{ flex: 1 }} numberOfLines={1}>{s.label}</T>
            <T size={13} color={c.muted} num>{share(s.pct)}</T>
            <T size={14} w={600} num style={{ minWidth: 90, textAlign: 'right' }}>{money(s.value)}</T>
          </View>
        ))}
        {note ? <T size={12} color={c.muted}>{note}</T> : null}
      </Card>
    </>
  );
}

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <T size={14} color={strong ? c.ink : c.muted} style={{ flex: 1 }}>{k}</T>
      <T size={14} w={strong ? 700 : 600} num color={strong ? c.gold : c.ink}>{v}</T>
    </View>
  );
}
