// Doelen: FIRE-projectie met schuifregelaars, mijlpalen, de noodbuffer en je gegevens.
// Inleg en rendement kun je uitproberen; "Opslaan als mijn doel" zet ze op de server.
import { useEffect, useState } from 'react';
import { ScrollView, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Line, Path } from 'react-native-svg';
import { HeroFrame } from '../components/Hero';
import { T } from '../components/T';
import { Button, Card, GoldCaption } from '../components/ui';
import { useMoney } from '../hooks/useMoney';
import { GOALS } from '../data/sample';
import { eur, num, share } from '../lib/format';
import { bufferMonths, milestones, monthsToTarget, projection, reachLabel } from '../lib/goals';
import { parseEuro } from '../lib/plan';
import { allocation } from '../lib/portfolio';
import { useApp, useColors } from '../state/app';
import { useData } from '../state/data';
import { font, hero } from '../theme/tokens';

export function Goals() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { say } = useApp();
  const { money } = useMoney();
  const { live, total, positions, profile, setProfile } = useData();
  const [monthly, setMonthly] = useState(profile.monthly);
  const [ret, setRet] = useState(profile.returnPct);
  const [form, setForm] = useState({ name: profile.name, fire: String(profile.fire), buffer: String(profile.buffer) });
  const [saving, setSaving] = useState(false);

  // Nieuw profiel van de server: schuifjes en velden daarop zetten.
  useEffect(() => {
    const t = setTimeout(() => {
      setMonthly(profile.monthly);
      setRet(profile.returnPct);
      setForm({ name: profile.name, fire: String(profile.fire), buffer: String(profile.buffer) });
    }, 0);
    return () => clearTimeout(t);
  }, [profile]);

  const from = live ? new Date() : new Date(2026, 9, 1);
  const months = monthsToTarget(total, monthly, ret, profile.fire);
  const series = projection(total, monthly, ret, profile.fire);
  const miles = milestones(total, monthly, ret, profile.fire, from);
  const firePct = profile.fire ? (total / profile.fire) * 100 : 0;
  const saved = live ? allocation(positions).savings : GOALS.bufferSaved;
  const bufLeft = Math.max(profile.buffer - saved, 0);
  const changed = monthly !== profile.monthly || ret !== profile.returnPct;

  const save = async (change: Parameters<typeof setProfile>[0], msg: string) => {
    setSaving(true);
    try {
      await setProfile(change);
      say(live ? msg : 'Voorbeeld: alleen op dit toestel');
    } catch (e) {
      say((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const saveForm = () => {
    const fire = parseEuro(form.fire);
    const buffer = parseEuro(form.buffer);
    if (!Number.isFinite(fire) || fire < 1000) return say('Vul een FIRE-doel in van minimaal € 1.000');
    if (!Number.isFinite(buffer) || buffer < 0) return say('Vul een bedrag in voor je noodbuffer');
    save({ name: form.name.trim(), fire, buffer }, 'Gegevens opgeslagen');
  };

  const input = { height: 44, borderRadius: 12, paddingHorizontal: 12, backgroundColor: c.surface2, color: c.ink, fontFamily: font.sansSemi, fontSize: 15 } as const;
  const endYear = from.getFullYear() + Math.ceil((series.length - 1) / 12);

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 104 + insets.bottom }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <T serif size={30} style={{ paddingTop: 16, paddingHorizontal: 24, paddingBottom: 12 }}>Doelen</T>

      <HeroFrame>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T size={11} w={600} color={hero.label} style={{ letterSpacing: 11 * 0.14, textTransform: 'uppercase' }}>FIRE · financiële vrijheid</T>
          <T size={12} w={700} color={hero.label} num>{share(firePct)}</T>
        </View>
        <T serif size={40} color={hero.amount} style={{ marginTop: 8 }}>{months >= 720 ? '—' : reachLabel(months, from)}</T>
        <T size={12} lh={1.45} color="#C4CCEF" style={{ marginTop: 4 }}>
          {`${money(total)} van ${eur(profile.fire)} · bij ${eur(monthly)} per maand en ${num(ret, 0, 1)}% rendement`}
        </T>
        <Chart series={series} target={profile.fire} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
          <T size={11} color="#C4CCEF">{String(from.getFullYear())}</T>
          <T size={11} color="#C4CCEF">{String(endYear)}</T>
        </View>
      </HeroFrame>

      <Card style={{ marginTop: 14, marginHorizontal: 16, padding: 18, gap: 18 }}>
        <Slider label="Maandelijkse inleg" value={monthly} min={0} max={2500} step={25} text={eur(monthly)} onChange={setMonthly} />
        <Slider label="Verwacht rendement" value={ret} min={2} max={10} step={0.5} text={`${num(ret, 0, 1)}% per jaar`} onChange={setRet} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {miles.map((m) => (
            <View key={m.label} style={{ flex: 1, backgroundColor: c.surface2, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 10 }}>
              <T size={11} color={c.muted}>{m.label} van je doel</T>
              <T size={14} w={700} style={{ marginTop: 2 }}>{m.when}</T>
            </View>
          ))}
        </View>
        {changed ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button variant="surface" label="Terug" onPress={() => { setMonthly(profile.monthly); setRet(profile.returnPct); }} />
            <Button label={saving ? 'Bezig…' : 'Opslaan als mijn doel'} onPress={() => save({ monthly, returnPct: ret }, 'Doel opgeslagen')} />
          </View>
        ) : null}
      </Card>

      <Card style={{ marginTop: 12, marginHorizontal: 16, padding: 18 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <T size={15} w={700}>Noodbuffer</T>
          <T size={12} color={c.muted}>{live ? 'Spaarrekening' : 'Rabo Spaarrekening'}</T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 8 }}>
          <T serif size={24} num>{money(saved)}</T>
          <T size={13} color={c.muted}>van {eur(profile.buffer)}</T>
        </View>
        <View style={{ height: 6, backgroundColor: c.surface2, borderRadius: 3, marginTop: 12, overflow: 'hidden' }}>
          <View style={{ width: `${Math.min(profile.buffer ? (saved / profile.buffer) * 100 : 0, 100)}%`, height: '100%', backgroundColor: c.pos, borderRadius: 3 }} />
        </View>
        <T size={12} color={c.muted} style={{ marginTop: 10 }}>
          {bufLeft > 0
            ? `Nog ${money(bufLeft)}${bufferMonths(saved, profile.buffer, 200) < 600 ? ` · bij € 200 per maand vol in ${reachLabel(bufferMonths(saved, profile.buffer, 200), from)}` : ''}`
            : 'Je buffer is vol. Wat erboven zit, kun je beleggen.'}
        </T>
      </Card>

      <View style={{ paddingTop: 26, paddingHorizontal: 24, paddingBottom: 10 }}>
        <GoldCaption>Jouw gegevens</GoldCaption>
      </View>
      <Card style={{ marginHorizontal: 16, padding: 16, gap: 12 }}>
        <Field label="Naam">
          <TextInput value={form.name} onChangeText={(name) => setForm((f) => ({ ...f, name }))} placeholder="Je voornaam" placeholderTextColor={c.faint} accessibilityLabel="Naam" style={{ ...input, flex: 1 }} />
        </Field>
        <Field label="FIRE-doel (€)">
          <TextInput value={form.fire} onChangeText={(fire) => setForm((f) => ({ ...f, fire }))} keyboardType="decimal-pad" accessibilityLabel="FIRE-doel" style={{ ...input, width: 140, textAlign: 'right' }} />
        </Field>
        <Field label="Noodbuffer (€)">
          <TextInput value={form.buffer} onChangeText={(buffer) => setForm((f) => ({ ...f, buffer }))} keyboardType="decimal-pad" accessibilityLabel="Noodbuffer" style={{ ...input, width: 140, textAlign: 'right' }} />
        </Field>
        <Button block variant="outline" label={saving ? 'Bezig…' : 'Gegevens opslaan'} onPress={saveForm} />
        <T size={12} lh={1.45} color={c.muted}>Je FIRE-doel geldt ook voor de meldingen bij elke 10% en voor de widget.</T>
      </Card>
    </ScrollView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
      <T size={14} w={600}>{label}</T>
      {children}
    </View>
  );
}

function Chart({ series, target }: { series: number[]; target: number }) {
  const [w, setW] = useState(300);
  const h = 110;
  const max = Math.max(target * 1.08, ...series);
  const x = (i: number) => (i / Math.max(series.length - 1, 1)) * w;
  const y = (v: number) => h - (v / max) * h;
  const line = series.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${w},${h} L0,${h} Z`;
  return (
    <View onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)} style={{ marginTop: 14, height: h }}>
      <Svg width={w} height={h}>
        <Line x1={0} x2={w} y1={y(target)} y2={y(target)} stroke={hero.rule} strokeOpacity={0.6} strokeDasharray="4 4" strokeWidth={1} />
        <Path d={area} fill="#FFFFFF" fillOpacity={0.1} />
        <Path d={line} fill="none" stroke="#FFFFFF" strokeWidth={2} />
      </Svg>
      <T size={10} color={hero.label} style={{ position: 'absolute', left: 0, top: Math.max(y(target) - 16, 0) }}>{`€ ${num(target / 1000)}k`}</T>
    </View>
  );
}

/** Schuifregelaar: tik of sleep over de balk. */
function Slider({ label, value, min, max, step, text, onChange }: {
  label: string; value: number; min: number; max: number; step: number; text: string; onChange: (v: number) => void;
}) {
  const c = useColors();
  const [w, setW] = useState(1);
  const pick = (x: number) => {
    const raw = min + Math.min(Math.max(x / w, 0), 1) * (max - min);
    onChange(Math.round(raw / step) * step);
  };
  const pos = ((value - min) / (max - min)) * 100;
  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T size={14} color={c.muted}>{label}</T>
        <T size={14} w={700} num>{text}</T>
      </View>
      <View
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(Math.min(max, Math.max(min, value + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
        style={{ height: 36, justifyContent: 'center', marginTop: 4 }}
      >
        <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: c.surface2 }}>
          <View style={{ width: `${pos}%`, height: '100%', borderRadius: 2, backgroundColor: c.accent }} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: `${pos}%`, marginLeft: -11, width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', boxShadow: '0 2px 6px rgba(0,0,0,0.3)' }} />
      </View>
    </View>
  );
}


