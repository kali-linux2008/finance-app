// Tabblad Strategieën (onder Orders): je BTC-ladders met fase, pot, treden, terugkoop en logboek.
// De server voert alles automatisch uit op OKX; hier kijk je mee, pauzeer je of verwijder je.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, RefreshControl, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { HeroFrame } from '../components/Hero';
import { Icon, type IconName } from '../components/Icon';
import { FadeUp } from '../components/motion';
import { T } from '../components/T';
import { Button, Card, GoldCaption } from '../components/ui';
import { useMoney } from '../hooks/useMoney';
import { deleteStrategy, getStrategies, updateStrategy } from '../lib/api';
import { fmtDayMonth, fmtTime, num } from '../lib/format';
import { PROFILES, sampleState, STATUS, type Market, type Status, type Strategy, type StrategyState } from '../lib/strategy';
import { useApp, useColors } from '../state/app';
import { useData } from '../state/data';
import { hero } from '../theme/tokens';

export function StrategyPanel({ bottom }: { bottom: number }) {
  const c = useColors();
  const { say } = useApp();
  const { live, server } = useData();
  const [data, setData] = useState<StrategyState | null>(live ? null : sampleState());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!live || !server) return;
    setLoading(true);
    try {
      setData(await getStrategies(server));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [live, server]);

  // Ook bij terugkomen van "Nieuwe BTC-ladder" opnieuw ophalen.
  useFocusEffect(useCallback(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]));

  const toggle = async (s: Strategy) => {
    if (!live || !server) return say('Voorbeeld: koppel eerst je server');
    try {
      await updateStrategy(server, s.id, { active: !s.active });
      say(s.active ? 'Gepauzeerd: er worden geen orders geplaatst' : 'Hervat');
      load();
    } catch (e) {
      say((e as Error).message);
    }
  };

  const remove = (s: Strategy) => {
    const go = async () => {
      if (!live || !server) return say('Voorbeeld: koppel eerst je server');
      try {
        await deleteStrategy(server, s.id);
        say('Strategie verwijderd');
        load();
      } catch (e) {
        say((e as Error).message);
      }
    };
    if (Platform.OS === 'web') return go();
    Alert.alert('Strategie verwijderen?', 'De server stopt ermee. Je BTC en euro op OKX blijven gewoon staan.', [
      { text: 'Nee', style: 'cancel' },
      { text: 'Verwijderen', style: 'destructive', onPress: go },
    ]);
  };

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 24 + bottom }}
      showsVerticalScrollIndicator={false}
      refreshControl={live ? <RefreshControl refreshing={loading} onRefresh={load} tintColor={c.gold} colors={[c.accent]} /> : undefined}
    >
      {error ? <T size={13} color={c.neg} style={{ paddingTop: 8, paddingHorizontal: 24 }}>{error}</T> : null}
      {!data && !error ? <ActivityIndicator color={c.gold} style={{ marginTop: 48 }} /> : null}
      {data ? <OkxBanner okx={data.okx} /> : null}
      {data?.strategies.map((s) => (
        <StrategyCard key={s.id} s={s} market={data.market} onToggle={() => toggle(s)} onRemove={() => remove(s)} />
      ))}
      {data && !data.strategies.length ? (
        <View style={{ alignItems: 'center', paddingTop: 40, paddingHorizontal: 32 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="candlestick_chart" size={32} color={c.gold} />
          </View>
          <T serif size={22} style={{ marginTop: 16 }}>Nog geen strategie</T>
          <T size={14} lh={1.5} color={c.muted} style={{ marginTop: 6, textAlign: 'center' }}>
            Een BTC-ladder verkoopt in treden op weg naar de top, spaart daarna in een pot en koopt na de top in drie delen terug.
          </T>
        </View>
      ) : null}
      {data ? (
        <View style={{ marginTop: 20, marginHorizontal: 16 }}>
          <Button block icon="add" label="Nieuwe BTC-ladder" onPress={() => router.push('/strategie-nieuw')} />
        </View>
      ) : null}
      <T size={12} lh={1.5} color={c.faint} style={{ paddingTop: 16, paddingHorizontal: 24, textAlign: 'center' }}>
        De server kijkt elke 2 minuten naar de koers en handelt alleen met BTC op OKX; je Trezor nooit.
        Noodstop op de server: python -m meridian strategie stop
      </T>
    </ScrollView>
  );
}

function OkxBanner({ okx }: { okx: StrategyState['okx'] }) {
  const c = useColors();
  const [color, text] = !okx.connected
    ? [c.neg, 'Nog geen handelssleutel voor OKX op de server: python -m meridian bron okx-handel']
    : okx.demo ? [c.pos, 'OKX Demo: de strategie handelt met oefengeld.']
    : okx.live ? [c.neg, 'Echt geld: de strategie plaatst echte orders op OKX.']
    : [c.neg, 'Echt geld staat uit op de server: orders worden geweigerd.'];
  return (
    <View style={{ marginTop: 4, marginHorizontal: 16, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.surface, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <T size={13} w={600} style={{ flex: 1 }}>{text}</T>
    </View>
  );
}

function StrategyCard({ s, market, onToggle, onRemove }: { s: Strategy; market: Market | null; onToggle: () => void; onRemove: () => void }) {
  const c = useColors();
  const { money, hide } = useMoney();
  const price = market?.price ?? s.price;
  const doneSteps = s.ladder.filter((r) => r.status === 'uitgevoerd').length;
  return (
    <View style={{ marginTop: 14 }}>
      <HeroFrame>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
            <View style={{ width: 14, height: 1, backgroundColor: hero.label }} />
            <T size={11} w={600} color={hero.label} numberOfLines={1} style={{ letterSpacing: 11 * 0.14, textTransform: 'uppercase' }}>
              {`${s.name} · cyclus ${s.cycle}`}
            </T>
          </View>
          <View style={{ paddingVertical: 3, paddingHorizontal: 8, borderRadius: 999, backgroundColor: s.active ? 'rgba(107,196,143,0.2)' : 'rgba(255,255,255,0.12)' }}>
            <T size={11} w={700} color={s.active ? '#9BE0B5' : '#C4CCEF'}>{s.active ? 'ACTIEF' : 'GEPAUZEERD'}</T>
          </View>
        </View>
        <T serif size={22} color={hero.amount} style={{ marginTop: 10 }}>{s.phaseName}</T>
        <View style={{ flexDirection: 'row', marginTop: 14, gap: 12 }}>
          <Stat label="BTC nu" value={price ? money(price) : '—'} />
          <Stat label="ATH-doel" value={money(s.athTarget)} />
          <Stat label="Pot" value={money(s.pot, true)} />
        </View>
        <View style={{ flexDirection: 'row', marginTop: 10, gap: 12 }}>
          <Stat label="Ladder-BTC" value={hide(num(s.btc, 6, 6))} />
          <Stat label="Waarde" value={s.btcValue != null ? money(s.btcValue) : '—'} />
          <Stat label="Treden" value={`${doneSteps} van ${s.ladder.length}`} />
        </View>
        {s.next ? (
          <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(217,188,130,0.2)', flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Icon name="arrow_forward" size={16} color={hero.label} />
            <T size={13} color="#E6EAFB" style={{ flex: 1 }}>{s.next}</T>
          </View>
        ) : null}
      </HeroFrame>

      {s.why ? (
        <View style={{ marginTop: 12, marginHorizontal: 16, flexDirection: 'row', gap: 10 }}>
          <Icon name="insights" size={18} color={c.gold} />
          <T size={13} lh={1.5} color={c.muted} style={{ flex: 1 }}>{s.why}</T>
        </View>
      ) : null}
      {market ? <Indicators m={market} /> : null}

      <View style={{ paddingTop: 22, paddingHorizontal: 24, paddingBottom: 10 }}>
        <GoldCaption>Verkoopladder</GoldCaption>
      </View>
      <Card style={{ marginHorizontal: 12, paddingVertical: 4 }}>
        {s.ladder.map((r) => (
          <Row key={r.step} n={r.step} title={`${money(r.price)} · ${Math.round(r.pct * 100)}% verkopen`} status={r.status}
            sub={r.status === 'uitgevoerd' ? `${num(r.qty ?? 0, 6, 6)} BTC → ${money(r.eur ?? 0, true)}${r.at ? ` · ${when(r.at)}` : ''}` : r.error ?? STATUS[r.status]}
            error={!!r.error} />
        ))}
      </Card>

      <View style={{ paddingTop: 22, paddingHorizontal: 24, paddingBottom: 10 }}>
        <GoldCaption>{s.top ? `Terugkoop · top ${money(s.top)}` : 'Terugkoop na de top'}</GoldCaption>
      </View>
      <Card style={{ marginHorizontal: 12, paddingVertical: 4 }}>
        {s.tranches.map((t) => (
          <Row key={t.tranche} n={t.tranche} status={t.status} error={!!t.error}
            title={t.price ? `${money(t.price)} · −${Math.round(t.pct * 100)}%` : `−${Math.round(t.pct * 100)}% onder de top`}
            sub={t.status === 'uitgevoerd' ? `${money(t.eur ?? 0, true)} → ${num(t.qty ?? 0, 6, 6)} BTC${t.at ? ` · ${when(t.at)}` : ''}` : t.error ?? `Een derde van de pot${s.wide ? ' (verbreed: hoge beweeglijkheid)' : ''}`} />
        ))}
      </Card>
      <T size={12} lh={1.5} color={c.muted} style={{ paddingTop: 10, paddingHorizontal: 24 }}>
        {`Maandinleg ${money(s.monthly)} op dag ${s.day}${s.nextDca ? ` (volgende: ${fmtDayMonth(new Date(`${s.nextDca}T12:00:00`))})` : ''}: ${s.phase === 'opbouw' ? 'koopt BTC' : 'gaat in de pot'}. Maximaal ${money(s.maxOrder)} per order. Profiel: ${PROFILES.find((p) => p[0] === s.profile)?.[1] ?? s.profile}.`}
      </T>

      {s.log.length ? (
        <>
          <View style={{ paddingTop: 22, paddingHorizontal: 24, paddingBottom: 10 }}>
            <GoldCaption>Logboek</GoldCaption>
          </View>
          <Card style={{ marginHorizontal: 12, paddingVertical: 6 }}>
            {s.log.slice(0, 10).map((e, i) => (
              <FadeUp key={`${e.at}-${i}`} index={i}>
                <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 8, paddingHorizontal: 16 }}>
                  <View style={{ width: 6, height: 6, borderRadius: 3, marginTop: 7, backgroundColor: e.kind === 'ok' ? c.pos : e.kind === 'warning' ? c.neg : c.accent }} />
                  <View style={{ flex: 1 }}>
                    <T size={13} lh={1.45}>{e.text}</T>
                    <T size={11} color={c.faint} style={{ marginTop: 2 }}>{when(e.at)}</T>
                  </View>
                </View>
              </FadeUp>
            ))}
          </Card>
        </>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16, marginHorizontal: 16 }}>
        <Button variant="outline" icon={s.active ? 'close' : 'autorenew'} label={s.active ? 'Pauzeren' : 'Hervatten'} onPress={onToggle} />
        <Button variant="surface" icon="delete" label="Verwijderen" onPress={onRemove} />
      </View>
    </View>
  );
}

const when = (at: number) => {
  const d = new Date(at * 1000);
  return `${fmtDayMonth(d)} ${fmtTime(d)}`;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <T size={11} color="#C4CCEF">{label}</T>
      <T size={15} w={600} num color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit style={{ marginTop: 2 }}>{value}</T>
    </View>
  );
}

function Indicators({ m }: { m: Market }) {
  const c = useColors();
  const items: [string, string][] = [
    ['Trendscore', m.score != null ? `${Math.round(m.score)}` : '—'],
    ['RSI (week)', m.rsiWeekly != null ? `${Math.round(m.rsiWeekly)}` : '—'],
    ['200d-gem.', m.sma200Dist != null ? `${m.sma200Dist >= 0 ? '+' : '−'}${num(Math.abs(m.sma200Dist), 1, 1)}%` : '—'],
    ['Beweging', m.atrPct != null ? `${num(m.atrPct, 1, 1)}%/dag` : '—'],
  ];
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 12, marginHorizontal: 12 }}>
      {items.map(([k, v]) => (
        <View key={k} style={{ flex: 1, backgroundColor: c.surface, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 10 }}>
          <T size={11} color={c.muted} numberOfLines={1}>{k}</T>
          <T size={14} w={700} num style={{ marginTop: 2 }}>{v}</T>
        </View>
      ))}
    </View>
  );
}

function Row({ n, title, sub, status, error }: { n: number; title: string; sub: string; status: Status; error?: boolean }) {
  const c = useColors();
  const done = status === 'uitgevoerd';
  const icon: IconName | null = done ? 'check' : status === 'overgeslagen' ? 'remove' : error ? 'error' : null;
  return (
    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 16, opacity: status === 'overgeslagen' ? 0.5 : 1 }}>
      <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: done ? c.gold : c.bg, boxShadow: `inset 0 0 0 1px ${c.goldLine}`, alignItems: 'center', justifyContent: 'center' }}>
        {icon ? <Icon name={icon} size={16} color={done ? c.onGold : error ? c.neg : c.gold} /> : <T serif size={14} color={c.gold}>{String(n)}</T>}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T size={15} w={600} num>{title}</T>
        <T size={12} color={error ? c.neg : c.muted} style={{ marginTop: 2 }} numberOfLines={2}>{sub}</T>
      </View>
      {status === 'nu' ? <T size={11} w={700} color={c.gold}>NU</T> : null}
    </View>
  );
}
