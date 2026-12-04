// Balans: alles op een rij. Wat je hebt, wat je schuldig bent, en wat je netto bezit.
// Beleggingen en bank komen van je bronnen; pensioen, woning en schulden vul je zelf in.
import { router } from 'expo-router';
import { View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { FadeUp, ScreenIn } from '../components/motion';
import { Cap } from '../components/PriveHero';
import { T } from '../components/T';
import { Button, IconButton } from '../components/ui';
import { useMoney } from '../hooks/useMoney';
import { balance, debtNote, type BalanceLine } from '../lib/balance';
import { share } from '../lib/format';
import { useColors } from '../state/app';
import { useData } from '../state/data';

export function Balance() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { money } = useMoney();
  const { positions, outside } = useData();
  const b = balance(positions, outside);
  const freePct = b.totalAssets ? (b.free / b.totalAssets) * 100 : 0;
  const nothingOutside = !outside;

  return (
    <ScreenIn style={{ backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 4, height: 56 }}>
        <IconButton name="arrow_back" size={24} label="Terug" onPress={() => router.back()} />
        <T size={16} w={700} style={{ marginLeft: 4, flex: 1 }}>Balans</T>
        <IconButton name="edit" size={22} label="Bewerken" onPress={() => router.push('/balans-bewerken')} />
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 + insets.bottom }} showsVerticalScrollIndicator={false}>
        <View style={{ paddingHorizontal: 24, paddingTop: 12 }}>
          <Cap>Netto vermogen</Cap>
          <T serif size={44} num numberOfLines={1} adjustsFontSizeToFit style={{ marginTop: 14 }}>{money(b.net)}</T>
          <T size={13} color={c.muted} style={{ marginTop: 6 }}>Alles wat je hebt, min wat je schuldig bent.</T>
        </View>

        {/* Verdeling vrij beschikbaar / vastgezet */}
        {b.totalAssets > 0 ? (
          <FadeUp style={{ marginTop: 24, marginHorizontal: 24 }}>
            <View style={{ flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: c.line }}>
              <View style={{ width: `${freePct}%`, backgroundColor: c.gold }} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
              <View>
                <T size={11} color={c.muted}>Vrij beschikbaar</T>
                <T size={15} w={700} num style={{ marginTop: 2 }}>{money(b.free)}</T>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <T size={11} color={c.muted}>Vastgezet</T>
                <T size={15} w={700} num style={{ marginTop: 2 }}>{money(b.locked)}</T>
              </View>
            </View>
          </FadeUp>
        ) : null}

        <Section title="Wat je hebt" total={money(b.totalAssets)} lines={b.assets} share={b.totalAssets} />
        {b.debts.length ? <Section title="Wat je schuldig bent" total={money(b.totalDebts)} lines={b.debts} share={b.totalAssets} debt /> : null}

        <FadeUp index={3} style={{ marginTop: 24, marginHorizontal: 24, gap: 6 }}>
          <T serif italic size={17} lh={1.5}>{debtNote(b)}</T>
        </FadeUp>

        {nothingOutside ? (
          <View style={{ marginTop: 28, marginHorizontal: 16, padding: 18, borderRadius: 4, borderWidth: 1, borderColor: c.line, gap: 10 }}>
            <T size={15} w={700}>Maak je balans compleet</T>
            <T size={13} lh={1.5} color={c.muted}>Vul je pensioen, woning, hypotheek en andere schulden in. Dan zie je hier je echte netto vermogen.</T>
            <Button label="Invullen" icon="add" onPress={() => router.push('/balans-bewerken')} />
          </View>
        ) : null}

        <T size={11.5} lh={1.5} color={c.faint} style={{ marginTop: 28, paddingHorizontal: 32, textAlign: 'center' }}>
          Pensioen, woning en schulden vul je zelf in en tellen niet mee in je belegd vermogen of je rendement.
        </T>
      </ScrollView>
    </ScreenIn>
  );
}

function Section({ title, total, lines, share: of, debt }: { title: string; total: string; lines: BalanceLine[]; share: number; debt?: boolean }) {
  const c = useColors();
  const { money } = useMoney();
  return (
    <FadeUp index={debt ? 2 : 1} style={{ marginTop: 32, marginHorizontal: 24 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.rule }}>
        <Cap>{title}</Cap>
        <T size={15} w={700} num color={debt ? c.neg : c.ink}>{debt ? `− ${total}` : total}</T>
      </View>
      {lines.map((l) => (
        <View key={l.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <T size={15} w={600} numberOfLines={1}>{l.label}</T>
              {!l.free && !debt ? <Icon name="lock" size={13} color={c.faint} /> : null}
            </View>
            {l.sub ? <T size={12} color={c.muted} numberOfLines={1} style={{ marginTop: 2 }}>{l.sub}</T> : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <T size={15} w={600} num>{money(l.value)}</T>
            {!debt && of > 0 ? <T size={11} num color={c.faint} style={{ marginTop: 2 }}>{share((l.value / of) * 100)}</T> : null}
          </View>
        </View>
      ))}
    </FadeUp>
  );
}
