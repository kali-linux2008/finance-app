// Balans bewerken: pensioen, woning, goud, overige bezittingen en schulden zelf invullen.
// Wordt op je server bewaard, zodat elke telefoon (en de widget) hetzelfde ziet.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View, type TextStyle } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { ScreenIn } from '../components/motion';
import { Cap } from '../components/PriveHero';
import { T } from '../components/T';
import { Button, IconButton } from '../components/ui';
import { OUTSIDE } from '../data/sample';
import { getManual, saveManual, type ManualState } from '../lib/api';
import { amountText, parseEuro } from '../lib/plan';
import { useApp, useColors } from '../state/app';
import { useData } from '../state/data';

type Row = { name: string; value: string };
type Form = { pensionName: string; pension: string; woz: string; mortgage: string; note: string; gold: string; assets: Row[]; debts: Row[] };

const txt = (v: number | null | undefined) => (v ? amountText(v) : '');

function toForm(m: ManualState): Form {
  return {
    pensionName: m.pension?.name ?? '', pension: txt(m.pension?.value),
    woz: txt(m.home?.woz), mortgage: txt(m.home?.mortgage), note: m.home?.note ?? '',
    gold: txt(m.gold_grams),
    assets: m.assets.map((a) => ({ name: a.name, value: txt(a.value) })),
    debts: m.debts.map((d) => ({ name: d.name, value: txt(d.value) })),
  };
}

const SAMPLE: ManualState = {
  gold_grams: 22,
  pension: { name: OUTSIDE.pensionName ?? 'Pensioen', value: OUTSIDE.pension ?? 0 },
  home: { woz: OUTSIDE.woz ?? 0, mortgage: OUTSIDE.mortgage ?? 0, note: OUTSIDE.mortgageNote ?? '' },
  assets: OUTSIDE.assets ?? [], debts: OUTSIDE.debts ?? [],
};

/** Leeg = 0; anders een geldig bedrag, of een foutmelding. */
function amount(raw: string, what: string): number {
  if (!raw.trim()) return 0;
  const v = parseEuro(raw);
  if (!Number.isFinite(v) || v < 0) throw new Error(`${what}: vul een geldig bedrag in.`);
  return v;
}

export function BalanceEdit() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { say } = useApp();
  const { live, server, refresh } = useData();
  const [form, setForm] = useState<Form | null>(live ? null : toForm(SAMPLE));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!live || !server) return;
    let gone = false;
    getManual(server).then((m) => !gone && setForm(toForm(m))).catch((e: Error) => !gone && setError(e.message));
    return () => {
      gone = true;
    };
  }, [live, server]);

  const set = (k: keyof Form) => (v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const setRow = (list: 'assets' | 'debts', i: number, k: keyof Row) => (v: string) =>
    setForm((f) => (f ? { ...f, [list]: f[list].map((r, j) => (j === i ? { ...r, [k]: v } : r)) } : f));
  const addRow = (list: 'assets' | 'debts') => setForm((f) => (f ? { ...f, [list]: [...f[list], { name: '', value: '' }] } : f));
  const dropRow = (list: 'assets' | 'debts', i: number) => setForm((f) => (f ? { ...f, [list]: f[list].filter((_, j) => j !== i) } : f));

  const save = async () => {
    if (!form) return;
    if (!live || !server) {
      say('Koppel eerst je server om dit op te slaan');
      return;
    }
    let change: Partial<ManualState>;
    try {
      const rows = (l: Row[], what: string) => l.filter((r) => r.name.trim() || r.value.trim()).map((r) => ({ name: r.name.trim() || what, value: amount(r.value, r.name || what) }));
      const pension = amount(form.pension, 'Pensioen');
      const woz = amount(form.woz, 'WOZ-waarde');
      change = {
        pension: pension ? { name: form.pensionName.trim() || 'Pensioen', value: pension } : null,
        home: woz ? { woz, mortgage: amount(form.mortgage, 'Hypotheek'), note: form.note.trim() } : null,
        gold_grams: amount(form.gold, 'Goud'),
        assets: rows(form.assets, 'Bezitting'),
        debts: rows(form.debts, 'Schuld'),
      };
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setSaving(true);
    try {
      await saveManual(server, change);
      await refresh(true);
      say('Balans opgeslagen');
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const input: TextStyle = { height: 44, borderRadius: 4, borderWidth: 1, borderColor: c.line, paddingHorizontal: 12, color: c.ink, fontSize: 15, backgroundColor: c.surface };
  const money = (value: string, onChange: (v: string) => void, label: string, width = 130) => (
    <TextInput value={value} onChangeText={onChange} keyboardType="decimal-pad" placeholder="€ 0" placeholderTextColor={c.faint} accessibilityLabel={label}
      style={{ ...input, width, textAlign: 'right' }} />
  );

  return (
    <ScreenIn style={{ backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 4, height: 56 }}>
        <IconButton name="close" size={24} label="Sluiten" onPress={() => router.back()} />
        <T size={16} w={700} style={{ marginLeft: 4 }}>Balans bewerken</T>
      </View>
      {!form ? (
        <View style={{ padding: 40, alignItems: 'center' }}>
          {error ? <T size={14} color={c.neg} style={{ textAlign: 'center' }}>{error}</T> : <ActivityIndicator color={c.gold} />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 + insets.bottom, gap: 28 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <T size={13} lh={1.5} color={c.muted} style={{ marginTop: 8 }}>
            Beleggingen en bankrekeningen komen automatisch van je bronnen. Vul hier aan wat Meridian niet zelf kan zien. Laat leeg wat je niet hebt.
          </T>

          <Group title="Pensioen" hint="Het opgebouwde bedrag staat op je UPO of op mijnpensioenoverzicht.nl.">
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TextInput value={form.pensionName} onChangeText={set('pensionName')} placeholder="Pensioenfonds" placeholderTextColor={c.faint} accessibilityLabel="Pensioenfonds" style={{ ...input, flex: 1 }} />
              {money(form.pension, set('pension'), 'Pensioen')}
            </View>
          </Group>

          <Group title="Woning" hint="De WOZ-waarde staat op je aanslag van de gemeente; de restschuld bij je hypotheekverstrekker.">
            <Line label="WOZ-waarde">{money(form.woz, set('woz'), 'WOZ-waarde')}</Line>
            <Line label="Hypotheek (restschuld)">{money(form.mortgage, set('mortgage'), 'Hypotheek')}</Line>
            <TextInput value={form.note} onChangeText={set('note')} placeholder="Omschrijving, bijv. annuïtair · 3,9% tot 2034" placeholderTextColor={c.faint} accessibilityLabel="Omschrijving hypotheek" style={input} />
          </Group>

          <Group title="Goud" hint="Fysiek goud in grammen. De waarde volgt elke dag de goudprijs.">
            <Line label="Gram">{money(form.gold, set('gold'), 'Goud in gram', 110)}</Line>
          </Group>

          <List title="Overige bezittingen" hint="Bijvoorbeeld je auto of een lening die je aan iemand gaf." rows={form.assets} placeholder="Auto"
            onName={(i) => setRow('assets', i, 'name')} onValue={(i) => setRow('assets', i, 'value')} onAdd={() => addRow('assets')} onDrop={(i) => dropRow('assets', i)} input={input} />

          <List title="Schulden" hint="Bijvoorbeeld je studieschuld, een persoonlijke lening of een creditcard." rows={form.debts} placeholder="Studieschuld"
            onName={(i) => setRow('debts', i, 'name')} onValue={(i) => setRow('debts', i, 'value')} onAdd={() => addRow('debts')} onDrop={(i) => dropRow('debts', i)} input={input} />

          {error ? <T size={13} color={c.neg}>{error}</T> : null}
          <Button block label={saving ? 'Bezig…' : 'Opslaan'} onPress={save} />
        </ScrollView>
      )}
    </ScreenIn>
  );
}

function Group({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{ gap: 10 }}>
      <Cap>{title}</Cap>
      <T size={12} lh={1.45} color={c.muted}>{hint}</T>
      {children}
    </View>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <T size={14} style={{ flex: 1 }}>{label}</T>
      {children}
    </View>
  );
}

function List({ title, hint, rows, placeholder, onName, onValue, onAdd, onDrop, input }: {
  title: string; hint: string; rows: Row[]; placeholder: string; input: TextStyle;
  onName: (i: number) => (v: string) => void; onValue: (i: number) => (v: string) => void; onAdd: () => void; onDrop: (i: number) => void;
}) {
  const c = useColors();
  return (
    <Group title={title} hint={hint}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TextInput value={r.name} onChangeText={onName(i)} placeholder={placeholder} placeholderTextColor={c.faint} accessibilityLabel={`${title} ${i + 1}: naam`} style={{ ...input, flex: 1 }} />
          <TextInput value={r.value} onChangeText={onValue(i)} keyboardType="decimal-pad" placeholder="€ 0" placeholderTextColor={c.faint} accessibilityLabel={`${title} ${i + 1}: bedrag`} style={{ ...input, width: 110, textAlign: 'right' }} />
          <IconButton name="delete" size={20} label="Weghalen" color={c.muted} onPress={() => onDrop(i)} />
        </View>
      ))}
      <Pressable onPress={onAdd} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}>
        <Icon name="add" size={20} color={c.gold} />
        <T size={14} w={600} color={c.gold}>Toevoegen</T>
      </Pressable>
    </Group>
  );
}
