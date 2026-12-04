// Meer: profiel, links naar de overige schermen en de schakelaars (thema, privacy, vingerafdruk).
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../components/Icon';
import { Pressy, ScreenIn } from '../components/motion';
import { Cap } from '../components/PriveHero';
import { T } from '../components/T';
import { ToggleRow } from '../components/Toggle';
import { UpdateRow } from '../components/UpdateCard';
import { Card, IconButton, Segmented } from '../components/ui';
import { ConfirmAuth } from '../components/ConfirmAuth';
import { disableNotifications, enableNotifications, inExpoGo } from '../lib/alerts';
import { initials } from '../lib/format';
import { getItem, KEYS } from '../lib/storage';
import { THEME_NAMES, useApp, useColors } from '../state/app';
import { useData } from '../state/data';
import { useLock } from '../state/lock';

type Row = [IconName, string, string, string];
// In groepen, zodat je snel vindt wat je zoekt. Jaarbrief zit bij Rapporten, meldingen instellen bij Meldingen.
const GROUPS: [string, Row[]][] = [
  ['Je geld', [
    ['account_balance', 'Balans', 'Alles wat je hebt en wat je schuldig bent', '/balans'],
    ['summarize', 'Rapporten & jaarbrief', 'Maand- en jaaroverzicht', '/rapporten'],
    ['payments', 'Inkomen & dividend', 'Ontvangen en verwacht dividend', '/inkomen'],
    ['insights', 'Inzichten & Box 3', 'Verdeling, spreiding en belasting', '/inzichten'],
    ['verified', 'Risico & kosten', 'Stresstest, marktcyclus en fondskosten', '/risico'],
  ]],
  ['Beleggen', [
    ['pending_actions', 'Orders & strategieën', 'Lopende orders en automatisch kopen', '/orders'],
    ['autorenew', 'Periodiek inleggen', 'Elke maand automatisch beleggen', '/periodiek'],
    ['star', 'Volglijst', 'Koersen volgen en koersalerts', '/volglijst'],
    ['balance', 'Herbalanceren', 'Terug naar je doelverdeling', '/herbalanceren'],
  ]],
  ['Gegevens', [
    ['receipt_long', 'Bankafschrift', 'Saldi en uitgaven bijwerken met een PDF of CSV', '/bank'],
    ['notifications', 'Meldingen', 'Alle meldingen en welke je krijgt', '/meldingen'],
  ]],
];

export function More() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { theme, setTheme, privacy, togglePrivacy, secureScreen, toggleSecureScreen, say, goTab } = useApp();
  const { lock, reset, biometricAvailable, biometricEnabled, setBiometricEnabled } = useLock();
  const { server, error, live, profile, sources, unpair } = useData();
  const [confirmReset, setConfirmReset] = useState(false);

  const doReset = async () => {
    setConfirmReset(false);
    try {
      if (notify) await disableNotifications().catch(() => {});
      await unpair();
      router.dismissAll?.();
      await reset();
    } catch (e) {
      say((e as Error).message);
    }
  };
  const [notify, setNotify] = useState(false);

  useEffect(() => {
    getItem(KEYS.notify).then((v) => setNotify(v === 'on')).catch(() => {});
  }, []);

  const toggleNotify = async () => {
    try {
      if (notify) {
        await disableNotifications();
        setNotify(false);
        say('Meldingen uit');
      } else {
        await enableNotifications();
        setNotify(true);
        say(inExpoGo ? 'Meldingen aan (in Expo Go alleen als de app open is)' : 'Meldingen aan');
      }
    } catch (e) {
      say((e as Error).message);
    }
  };
  return (
    <ScreenIn style={{ backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 4, height: 56 }}>
        <IconButton name="arrow_back" size={24} onPress={() => router.back()} />
        <T size={16} w={700} style={{ marginLeft: 4 }}>Meer</T>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 4, paddingHorizontal: 24, paddingBottom: 16 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
            <T size={18} w={700}>{initials(profile.name)}</T>
          </View>
          <Pressable onPress={() => { router.back(); goTab('goals'); }} style={{ flex: 1 }}>
            <T serif size={22}>{profile.name || 'Je naam'}</T>
            <T size={13} color={c.muted}>{live ? `${sources.length} ${sources.length === 1 ? 'bron' : 'bronnen'} · gegevens bij Doelen` : 'Basisvaluta EUR · 5 bronnen'}</T>
          </Pressable>
        </View>

        <Card style={{ marginHorizontal: 12, paddingVertical: 4 }}>
          <Pressable onPress={() => router.push('/server')} style={{ flexDirection: 'row', gap: 16, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16 }}>
            <Icon name="sync" size={22} color={server ? (error ? c.neg : c.pos) : c.muted} />
            <View style={{ flex: 1 }}>
              <T size={15} w={600}>Server</T>
              <T size={12} color={c.muted} style={{ marginTop: 2 }} numberOfLines={1}>
                {server ? `${error ? 'Niet bereikbaar' : 'Gekoppeld'} · ${server.url.replace(/^https?:\/\//, '')}` : 'Niet gekoppeld · je ziet voorbeelddata'}
              </T>
            </View>
            <Icon name="chevron_right" size={20} color={c.faint} />
          </Pressable>
          <UpdateRow />
        </Card>

        {GROUPS.map(([title, rows]) => (
          <View key={title} style={{ marginTop: 22 }}>
            <View style={{ paddingHorizontal: 28, paddingBottom: 8 }}>
              <Cap>{title}</Cap>
            </View>
            <Card style={{ marginHorizontal: 12, paddingVertical: 4 }}>
              {rows.map(([icon, label, sub, route]) => (
                <Pressy key={label} onPress={() => router.push(route as never)} style={{ flexDirection: 'row', gap: 16, alignItems: 'center', paddingVertical: 13, paddingHorizontal: 16 }}>
                  <Icon name={icon} size={22} color={c.gold} />
                  <View style={{ flex: 1 }}>
                    <T size={15} w={600}>{label}</T>
                    <T size={12} color={c.muted} style={{ marginTop: 2 }}>{sub}</T>
                  </View>
                  <Icon name="chevron_right" size={20} color={c.faint} />
                </Pressy>
              ))}
            </Card>
          </View>
        ))}

        <View style={{ marginTop: 22, paddingHorizontal: 28, paddingBottom: 8 }}>
          <Cap>Instellingen</Cap>
        </View>
        <Card style={{ marginHorizontal: 12, paddingVertical: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
            <T size={15} w={600}>Thema</T>
            <Segmented items={THEME_NAMES} value={theme} onChange={setTheme} />
          </View>
          <ToggleRow label="Privacymodus" sub="Bedragen verbergen" on={privacy} onToggle={togglePrivacy} />
          <ToggleRow label="Schermbeveiliging" sub="Geen schermafbeeldingen en geen bedragen in recente apps" on={secureScreen} onToggle={toggleSecureScreen} />
          <ToggleRow
            label="Meldingen"
            sub={inExpoGo ? 'In Expo Go alleen als de app open is' : 'Ook als de app dicht is (ongeveer elk kwartier)'}
            on={notify}
            onToggle={toggleNotify}
          />
          <ToggleRow
            label="Vingerafdruk bij openen"
            sub={biometricAvailable ? 'Pincode als terugval' : 'Geen vingerafdruk ingesteld op dit toestel'}
            on={biometricAvailable && biometricEnabled}
            onToggle={() => (biometricAvailable ? setBiometricEnabled(!biometricEnabled) : say('Stel eerst een vingerafdruk in bij de Android-instellingen'))}
          />
        </Card>

        <Pressable onPress={lock} style={{ marginTop: 12, marginHorizontal: 16, height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: c.line, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="lock" size={20} />
          <T size={15} w={600}>Vergrendelen</T>
        </Pressable>

        <Pressable onPress={() => setConfirmReset(true)} style={{ marginTop: 10, marginHorizontal: 16, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }}>
          <T size={14} w={600} color={c.neg}>App resetten</T>
        </Pressable>
        <T size={12} lh={1.5} color={c.faint} style={{ paddingHorizontal: 32, textAlign: 'center' }}>
          Wist op dit toestel je pincode, koppeling en instellingen. Je gegevens op de server blijven staan; daarna koppel je opnieuw met een koppelcode.
        </T>
      </ScrollView>
      {confirmReset ? (
        <ConfirmAuth title="App resetten?" sub="Alles op deze telefoon wordt gewist. Je server houdt je gegevens." onOk={doReset} onCancel={() => setConfirmReset(false)} />
      ) : null}
    </ScreenIn>
  );
}
