// Welkom: na het kiezen van je pincode (eerste keer of na "App resetten") je naam invullen en je
// server koppelen. Overslaan kan; dan zie je de voorbeelddata en koppel je later via Meer → Server.
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BrandMark } from '../components/BrandMark';
import { Icon } from '../components/Icon';
import { T } from '../components/T';
import { Button } from '../components/ui';
import { saveProfile } from '../lib/api';
import { useColors } from '../state/app';
import { useData } from '../state/data';
import { font, hero } from '../theme/tokens';

type Step = 'naam' | 'server' | 'klaar';

export function Welcome({ onDone }: { onDone: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { pair } = useData();
  const [step, setStep] = useState<Step>('naam');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [paired, setPaired] = useState(false);

  const doPair = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const cfg = await pair(url, code);
      if (name.trim()) await saveProfile(cfg, { name: name.trim() }).catch(() => {});
      setPaired(true);
      setStep('klaar');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Koppelen mislukt');
    } finally {
      setBusy(false);
    }
  };

  const input = { height: 52, borderRadius: 16, paddingHorizontal: 16, backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF', fontFamily: font.sansSemi, fontSize: 17 } as const;
  const dots = (['naam', 'server', 'klaar'] as Step[]).map((s) => (
    <View key={s} style={{ width: s === step ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: s === step ? hero.rule : 'rgba(255,255,255,0.25)' }} />
  ));

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundImage: c.heroBg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24, paddingHorizontal: 28 }}>
        <View style={{ alignItems: 'center' }}>
          <BrandMark size={56} />
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 20 }}>{dots}</View>
        </View>

        {step === 'naam' ? (
          <View style={{ marginTop: 36, gap: 14, flex: 1 }}>
            <T serif size={32} color={hero.amount}>Welkom bij Meridian</T>
            <T size={15} lh={1.5} color="#C4CCEF">Je eigen overzicht van al je geld: beleggingen, crypto, sparen en doelen. Hoe mogen we je noemen?</T>
            <TextInput value={name} onChangeText={setName} placeholder="Je voornaam" placeholderTextColor="rgba(255,255,255,0.4)" autoFocus
              autoCapitalize="words" returnKeyType="next" onSubmitEditing={() => setStep('server')} accessibilityLabel="Je naam" style={{ ...input, marginTop: 8 }} />
            <View style={{ flex: 1 }} />
            <Button label="Volgende" block onPress={() => setStep('server')} />
          </View>
        ) : null}

        {step === 'server' ? (
          <View style={{ marginTop: 36, gap: 14, flex: 1 }}>
            <T serif size={30} color={hero.amount}>{name.trim() ? `Hoi ${name.trim().split(' ')[0]}, koppel je server` : 'Koppel je server'}</T>
            <T size={14} lh={1.5} color="#C4CCEF">
              Maak op je server een koppelcode (10 minuten geldig):{'\n'}docker compose exec meridian python -m meridian koppelcode
            </T>
            <TextInput value={url} onChangeText={setUrl} placeholder="192.168.1.20:8000" placeholderTextColor="rgba(255,255,255,0.4)"
              autoCapitalize="none" autoCorrect={false} keyboardType="url" accessibilityLabel="Adres van de server" style={input} />
            <TextInput value={code} onChangeText={(t) => setCode(t.replace(/[^0-9]/g, '').slice(0, 6))} placeholder="123456"
              placeholderTextColor="rgba(255,255,255,0.4)" keyboardType="number-pad" accessibilityLabel="Koppelcode" style={{ ...input, letterSpacing: 4 }} />
            {message ? <T size={13} color="#F2A99A">{message}</T> : null}
            <View style={{ flex: 1 }} />
            {busy ? <ActivityIndicator color={hero.rule} /> : (
              <Button label="Koppelen" block onPress={doPair} style={{ opacity: url && code.length === 6 ? 1 : 0.5 }} />
            )}
            <Pressable onPress={() => setStep('klaar')} style={{ alignItems: 'center', paddingVertical: 12 }}>
              <T size={14} w={600} color="#C4CCEF">Later · eerst de voorbeelddata bekijken</T>
            </Pressable>
          </View>
        ) : null}

        {step === 'klaar' ? (
          <View style={{ marginTop: 36, gap: 14, flex: 1 }}>
            <T serif size={32} color={hero.amount}>{paired ? 'Je bent klaar' : 'Bijna klaar'}</T>
            {(paired
              ? [['sync', 'Je server is gekoppeld; je cijfers komen eraan.'], ['flag', 'Zet je maandinleg en FIRE-doel bij Doelen.'], ['fingerprint', 'Vingerafdruk aan of uit bij Meer.']]
              : [['science', 'Je ziet nu voorbeelddata.'], ['sync', 'Koppelen kan altijd via Meer → Server.']]
            ).map(([icon, text]) => (
              <View key={text} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={icon as 'sync'} size={18} color={hero.rule} />
                </View>
                <T size={15} lh={1.45} color="#E6EAFB" style={{ flex: 1 }}>{text}</T>
              </View>
            ))}
            <View style={{ flex: 1 }} />
            <Button label="Naar mijn overzicht" block onPress={onDone} />
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
