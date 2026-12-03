// Nieuwe BTC-ladder: treden, pot en terugkoop instellen, met de rekentabel erbij.
// Treden die de koers nu al gehaald heeft, kies je zelf: overslaan of meteen uitvoeren.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmAuth } from '../components/ConfirmAuth';
import { Icon, type IconName } from '../components/Icon';
import { ScreenIn } from '../components/motion';
import { T } from '../components/T';
import { Button, Card, GoldCaption, IconButton, Segmented } from '../components/ui';
import { useMoney } from '../hooks/useMoney';
import { createStrategy, getStrategies } from '../lib/api';
import { num } from '../lib/format';
import { parseEuro } from '../lib/plan';
import { DEFAULT_LADDER, DEFAULT_TRANCHES, preview, PROFILES, rebuy, sampleState, tranchePrices, type Profile, type StrategyState } from '../lib/strategy';
import { useApp, useColors } from '../state/app';
import { useData } from '../state/data';
import { font } from '../theme/tokens';

type Rung = { price: number; pct: number };

export function StrategyNew() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { say } = useApp();
  const { money } = useMoney();
  const { live, server } = useData();
  const [info, setInfo] = useState<StrategyState | null>(live ? null : sampleState());
  const [btcText, setBtcText] = useState(live ? '' : '0,021667');
  const [monthlyText, setMonthlyText] = useState('125');
  const [day, setDay] = useState(1);
  const [profile, setProfile] = useState<Profile>('gebalanceerd');
  const [anchor, setAnchor] = useState(120000);
  const [extended, setExtended] = useState(150000);
  const [maxText, setMaxText] = useState('1000');
  const [ladder, setLadder] = useState<Rung[]>(DEFAULT_LADDER);
  const [tranches, setTranches] = useState(DEFAULT_TRANCHES);
  const [now, setNow] = useState<Record<number, boolean>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!live || !server) return;
    getStrategies(server)
      .then((s) => {
        setInfo(s);
        if (s.okx.btc != null) setBtcText(num(s.okx.btc, 0, 8).replace(/\./g, ''));
      })
      .catch((e) => say((e as Error).message));
  }, [live, server, say]);

  const price = info?.market?.price ?? null;
  const btc = parseEuro(btcText);
  const monthly = parseEuro(monthlyText);
  const maxOrder = parseEuro(maxText);
  const sorted = [...ladder].sort((a, b) => a.price - b.price);
  const calc = preview(Number.isFinite(btc) ? btc : 0, sorted);
  const tPrices = tranchePrices(anchor, tranches);
  const potAfter = calc.pot + 6 * (Number.isFinite(monthly) ? monthly : 0);
  const extra = rebuy(potAfter, tPrices);
  const problem = !Number.isFinite(btc) || btc < 0 ? 'Vul in hoeveel BTC op OKX mee mag doen.'
    : !Number.isFinite(monthly) || monthly < 0 ? 'Vul een maandinleg in (0 mag).'
    : !Number.isFinite(maxOrder) || maxOrder < 10 ? 'Maximum per order: minimaal € 10.'
    : extended <= anchor ? 'Het verlengde doel moet hoger zijn dan het anker.'
    : new Set(sorted.map((r) => r.price)).size !== sorted.length ? 'Twee treden hebben dezelfde koers.'
    : '';
  const okx = info?.okx;
  const hit = (r: Rung) => price != null && price >= r.price;

  const setRung = (i: number, change: Partial<Rung>) =>
    setLadder((l) => l.map((r, j) => (j === i ? { price: Math.max(1000, change.price ?? r.price), pct: Math.min(1, Math.max(0.05, change.pct ?? r.pct)) } : r)));

  const create = async () => {
    setConfirm(false);
    if (!live || !server) {
      say('Voorbeeld: koppel eerst je server');
      return;
    }
    setBusy(true);
    try {
      await createStrategy(server, {
        btc, monthly, day, profile, anchorAth: anchor, extendedAth: extended, maxOrder,
        ladder: sorted, tranches, executeNow: sorted.filter((r) => hit(r) && now[r.price]).map((r) => r.price),
      });
      say('BTC-ladder aangemaakt');
      router.back();
    } catch (e) {
      say((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const input = { height: 44, borderRadius: 12, paddingHorizontal: 12, backgroundColor: c.surface2, color: c.ink, fontFamily: font.sansSemi, fontSize: 15 } as const;
  const nowCount = sorted.filter((r) => hit(r) && now[r.price]).length;

  return (
    <ScreenIn style={{ backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 4, height: 56 }}>
        <IconButton name="arrow_back" size={24} onPress={() => router.back()} />
        <T size={16} w={700} style={{ marginLeft: 4 }}>Nieuwe BTC-ladder</T>
      </View>
      {!info ? <ActivityIndicator color={c.gold} style={{ marginTop: 48 }} /> : (
        <ScrollView contentContainerStyle={{ paddingBottom: 32 + insets.bottom }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <T size={14} lh={1.5} color={c.muted} style={{ paddingHorizontal: 24 }}>
            {`BTC staat nu op ${price ? money(price) : '…'}. De server verkoopt in treden tot het ATH-doel, spaart daarna in een pot en koopt na de top in drie delen terug. Alles gaat automatisch op OKX${okx?.demo ? ' (demo)' : ''}.`}
          </T>
          {okx && !okx.connected ? <Banner icon="error" color={c.neg} text="Nog geen OKX-handelssleutel op de server: python -m meridian bron okx-handel --demo" /> : null}
          {okx?.connected && !okx.demo ? <Banner icon="error" color={c.neg} text={okx.live ? 'Let op: dit is je echte OKX-account. Orders gebruiken echt geld.' : 'Echt geld staat uit op de server; orders worden geweigerd tot je het aanzet.'} /> : null}

          <Caption>Startpositie</Caption>
          <Card style={{ marginHorizontal: 12, padding: 16, gap: 12 }}>
            <Field label="BTC op OKX die meedoet" sub={okx?.btc != null ? `Nu op OKX: ${num(okx.btc, 0, 8)} BTC` : 'Je Trezor doet nooit mee'}>
              <TextInput value={btcText} onChangeText={setBtcText} keyboardType="decimal-pad" accessibilityLabel="BTC" style={{ ...input, width: 130, textAlign: 'right' }} />
            </Field>
            <Field label="Maandinleg via OKX" sub="Je zet het geld zelf op OKX">
              <TextInput value={monthlyText} onChangeText={setMonthlyText} keyboardType="decimal-pad" accessibilityLabel="Maandinleg" style={{ ...input, width: 100, textAlign: 'right' }} />
            </Field>
            <Field label="Op dag" sub="van elke maand">
              <Stepper value={`${day}`} onMinus={() => setDay(Math.max(1, day - 1))} onPlus={() => setDay(Math.min(28, day + 1))} />
            </Field>
            <Field label="Maximum per order" sub="Veiligheid: grotere orders worden kleiner gemaakt">
              <TextInput value={maxText} onChangeText={setMaxText} keyboardType="decimal-pad" accessibilityLabel="Maximum per order" style={{ ...input, width: 100, textAlign: 'right' }} />
            </Field>
          </Card>

          <Caption>ATH-doel</Caption>
          <View style={{ flexDirection: 'row', paddingHorizontal: 16 }}>
            <Segmented items={PROFILES.map(([k, l]) => [k, l] as [Profile, string])} value={profile} onChange={setProfile} weights={[700, 600]} />
          </View>
          <T size={12} color={c.muted} style={{ paddingHorizontal: 24, paddingTop: 8 }}>{PROFILES.find((p) => p[0] === profile)?.[2]}</T>
          <Card style={{ marginTop: 10, marginHorizontal: 12, padding: 16, gap: 12 }}>
            <Field label="Anker (vorige top)" sub="Hier gaat de inleg naar de pot">
              <Stepper value={money(anchor)} onMinus={() => setAnchor(Math.max(10000, anchor - 5000))} onPlus={() => setAnchor(anchor + 5000)} />
            </Field>
            <Field label="Verlengd doel" sub={profile === 'conservatief' ? 'Niet gebruikt bij conservatief' : 'Bij een sterke uitbraak (+ trede van 20%)'}>
              <Stepper value={money(extended)} onMinus={() => setExtended(Math.max(anchor + 5000, extended - 5000))} onPlus={() => setExtended(extended + 5000)} />
            </Field>
          </Card>

          <Caption>{`Verkoopladder · ${sorted.length} treden`}</Caption>
          <Card style={{ marginHorizontal: 12, paddingVertical: 4 }}>
            {calc.rows.map((r) => {
              const i = ladder.findIndex((x) => x.price === r.price && x.pct === r.pct);
              const already = hit(r);
              return (
                <View key={`${r.price}-${i}`} style={{ paddingVertical: 10, paddingHorizontal: 14, }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Stepper value={money(r.price)} onMinus={() => setRung(i, { price: r.price - 5000 })} onPlus={() => setRung(i, { price: r.price + 5000 })} />
                    <View style={{ flex: 1 }} />
                    <Stepper value={`${Math.round(r.pct * 100)}%`} onMinus={() => setRung(i, { pct: r.pct - 0.05 })} onPlus={() => setRung(i, { pct: r.pct + 0.05 })} />
                    <IconButton name="delete" size={18} label="Trede weg" onPress={() => setLadder((l) => (l.length > 1 ? l.filter((_, j) => j !== i) : l))} />
                  </View>
                  <T size={12} color={c.muted} style={{ marginTop: 4 }}>
                    {`${num(r.sold, 6, 6)} BTC → ${money(r.eur, true)} · pot ${money(r.pot, true)} · rest ${num(r.restPct, 1, 1)}%`}
                  </T>
                  {already ? (
                    <Pressable onPress={() => setNow((n) => ({ ...n, [r.price]: !n[r.price] }))} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
                      <Icon name={now[r.price] ? 'check_box' : 'check_box_outline_blank'} size={20} color={now[r.price] ? c.neg : c.muted} />
                      <T size={12} w={600} color={now[r.price] ? c.neg : c.muted}>
                        {now[r.price] ? 'Koers is al hoger: meteen verkopen bij het starten' : 'Koers is al hoger: overslaan (tik om meteen te verkopen)'}
                      </T>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
            <Pressable
              onPress={() => setLadder((l) => [...l, { price: Math.max(...l.map((r) => r.price)) + 5000, pct: 0.2 }])}
              style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16 }}
            >
              <Icon name="add" size={20} color={c.accent} />
              <T size={14} w={700} color={c.accent}>Trede toevoegen</T>
            </Pressable>
          </Card>

          <Caption>Terugkopen na de top</Caption>
          <Card style={{ marginHorizontal: 12, paddingVertical: 4 }}>
            {tranches.map((p, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 16 }}>
                <T size={14} w={600} style={{ flex: 1 }}>{`Tranche ${i + 1} · ${money(tPrices[i])}`}</T>
                <Stepper
                  value={`−${Math.round(p * 100)}%`}
                  onMinus={() => setTranches((t) => t.map((x, j) => (j === i ? Math.max(0.01, Math.round((x - 0.01) * 100) / 100) : x)))}
                  onPlus={() => setTranches((t) => t.map((x, j) => (j === i ? Math.min(0.85, Math.round((x + 0.01) * 100) / 100) : x)))}
                />
              </View>
            ))}
            <T size={12} lh={1.5} color={c.muted} style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
              {`Onder de echte top (hier gerekend vanaf ${money(anchor)}). Bij hoge beweeglijkheid verbreedt de server naar −20/−35/−50%.`}
            </T>
          </Card>

          <Caption>Rekenvoorbeeld</Caption>
          <Card style={{ marginHorizontal: 12, padding: 16, gap: 6 }}>
            <Line k="Pot na alle treden" v={money(calc.pot, true)} />
            <Line k="Kern-BTC die blijft" v={`${num(calc.rest, 6, 6)} BTC`} />
            <Line k={`Pot na 6 maanden inleg`} v={money(potAfter, true)} />
            <Line k="Terugkoop levert op" v={`+${num(extra, 6, 6)} BTC`} />
            <Line k="Totaal daarna" v={`${num(calc.rest + extra, 6, 6)} BTC`} strong />
          </Card>

          <View style={{ marginTop: 20, marginHorizontal: 16, gap: 8 }}>
            {problem ? <T size={13} color={c.neg} style={{ textAlign: 'center' }}>{problem}</T> : null}
            <Button block icon="fingerprint" label={busy ? 'Bezig…' : nowCount ? `Starten (${nowCount} trede${nowCount === 1 ? '' : 'n'} meteen)` : 'Starten'}
              onPress={() => (problem || busy ? undefined : setConfirm(true))} />
            <T size={12} lh={1.5} color={c.muted} style={{ textAlign: 'center' }}>
              Na het starten handelt de server zelf. Pauzeren of verwijderen kan altijd onder Orders → Strategieën.
            </T>
          </View>
        </ScrollView>
      )}
      {confirm ? (
        <ConfirmAuth
          title="BTC-ladder starten"
          sub={`${num(btc, 0, 8)} BTC · ${money(monthly)} per maand · ${nowCount ? `${nowCount} trede(n) meteen verkopen` : 'niets meteen verkopen'}`}
          onOk={create}
          onCancel={() => setConfirm(false)}
        />
      ) : null}
    </ScreenIn>
  );
}

function Caption({ children }: { children: string }) {
  return (
    <View style={{ paddingTop: 24, paddingHorizontal: 24, paddingBottom: 10 }}>
      <GoldCaption>{children}</GoldCaption>
    </View>
  );
}

function Field({ label, sub, children }: { label: string; sub: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <T size={15} w={600}>{label}</T>
        <T size={12} color={c.muted} style={{ marginTop: 2 }}>{sub}</T>
      </View>
      {children}
    </View>
  );
}

function Stepper({ value, onMinus, onPlus }: { value: string; onMinus: () => void; onPlus: () => void }) {
  const c = useColors();
  const btn = (icon: IconName, on: () => void, label: string) => (
    <Pressable onPress={on} accessibilityLabel={label} hitSlop={4}
      style={({ pressed }) => ({ width: 30, height: 30, borderRadius: 15, boxShadow: `inset 0 0 0 1px ${c.goldLine}`, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.9 : 1 }] })}>
      <Icon name={icon} size={16} color={c.gold} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {btn('remove', onMinus, `${value} lager`)}
      <T size={14} w={700} num style={{ minWidth: 72, textAlign: 'center' }}>{value}</T>
      {btn('add', onPlus, `${value} hoger`)}
    </View>
  );
}

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <T size={14} color={strong ? c.ink : c.muted}>{k}</T>
      <T size={14} w={strong ? 700 : 600} num color={strong ? c.gold : c.ink}>{v}</T>
    </View>
  );
}

function Banner({ icon, color, text }: { icon: IconName; color: string; text: string }) {
  return (
    <View style={{ marginTop: 12, marginHorizontal: 16, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16, boxShadow: `inset 0 0 0 1px ${color}`, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
      <Icon name={icon} size={20} color={color} />
      <T size={13} w={600} color={color} style={{ flex: 1 }}>{text}</T>
    </View>
  );
}
