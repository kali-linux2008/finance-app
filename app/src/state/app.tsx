// Gedeelde app-status: thema, privacymodus, melding onderin en de actieve tab.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getItem, KEYS, setItem } from '../lib/storage';
import { refreshWidgets } from '../widgets/update';
import * as ScreenCapture from 'expo-screen-capture';
import { Platform } from 'react-native';
import { dark, light, prive, type Palette } from '../theme/tokens';
import type { Filter } from '../lib/portfolio';

export type ThemeName = 'prive' | 'dark' | 'light';
const PALETTES: Record<ThemeName, Palette> = { prive, dark, light };
export const THEME_NAMES: [ThemeName, string][] = [['prive', 'Privé'], ['dark', 'Donker'], ['light', 'Licht']];
export type TabName = 'overview' | 'portfolio' | 'goals' | 'activity';
export type PortfolioView = { group: 'cat' | 'src'; metric: 'dag' | 'tot'; filter: Filter };

type AppState = {
  theme: ThemeName;
  /** true voor Privé en Donker: lichte tekst op een donkere achtergrond. */
  isDark: boolean;
  colors: Palette;
  setTheme: (t: ThemeName) => void;
  privacy: boolean;
  togglePrivacy: () => void;
  /** Schermbeveiliging: geen schermafbeeldingen en een leeg plaatje in "recente apps". Standaard aan. */
  secureScreen: boolean;
  toggleSecureScreen: () => void;
  toast: string | null;
  say: (msg: string) => void;
  tab: TabName;
  /** Wisselt van tab; optioneel met een portefeuille-filter (vanuit "Waar het staat"). */
  goTab: (tab: TabName, view?: Partial<PortfolioView>) => void;
  portfolioView: PortfolioView;
  setPortfolioView: (v: Partial<PortfolioView>) => void;
};

const Ctx = createContext<AppState | null>(null);

/** FLAG_SECURE op Android: geen schermafbeeldingen of opnames, en geen bedragen in "recente apps". */
function applySecureScreen(on: boolean) {
  if (Platform.OS !== 'android') return;
  (on ? ScreenCapture.preventScreenCaptureAsync('meridian') : ScreenCapture.allowScreenCaptureAsync('meridian')).catch(() => {});
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>('prive');
  const [privacy, setPrivacy] = useState(false);
  const [secureScreen, setSecureScreen] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [tab, setTab] = useState<TabName>('overview');
  const [portfolioView, setView] = useState<PortfolioView>({ group: 'cat', metric: 'dag', filter: 'Alles' });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Thema onthouden tussen keren openen.
  useEffect(() => {
    getItem(KEYS.theme).then((v) => v && v in PALETTES && setThemeState(v as ThemeName)).catch(() => {});
  }, []);
  const setTheme = useCallback((t: ThemeName) => {
    setThemeState(t);
    setItem(KEYS.theme, t).catch(() => {});
  }, []);

  // Privacymodus onthouden; de widgets op je startscherm volgen hem ook.
  useEffect(() => {
    getItem(KEYS.privacy).then((v) => v === 'on' && setPrivacy(true)).catch(() => {});
  }, []);
  const togglePrivacy = useCallback(() => {
    const next = !privacy;
    setPrivacy(next);
    setItem(KEYS.privacy, next ? 'on' : 'off').then(() => refreshWidgets(null, true)).catch(() => {});
  }, [privacy]);

  // Schermbeveiliging: standaard aan, zoals bij een bank-app. Alleen uit als je dat zelf kiest.
  useEffect(() => {
    getItem(KEYS.secureScreen).then((v) => v === 'off' && setSecureScreen(false)).catch(() => {});
  }, []);
  useEffect(() => {
    applySecureScreen(secureScreen);
  }, [secureScreen]);
  const toggleSecureScreen = useCallback(() => {
    const next = !secureScreen;
    setSecureScreen(next);
    setItem(KEYS.secureScreen, next ? 'on' : 'off').catch(() => {});
  }, [secureScreen]);

  const say = useCallback((msg: string) => {
    clearTimeout(timer.current);
    setToast(msg);
    timer.current = setTimeout(() => setToast(null), 2400);
  }, []);
  const setPortfolioView = useCallback((v: Partial<PortfolioView>) => setView((s) => ({ ...s, ...v })), []);
  const goTab = useCallback((t: TabName, view?: Partial<PortfolioView>) => {
    if (view) setView((s) => ({ ...s, ...view }));
    setTab(t);
  }, []);

  const value = useMemo<AppState>(() => ({
    theme, isDark: theme !== 'light', colors: PALETTES[theme], setTheme,
    privacy, togglePrivacy, secureScreen, toggleSecureScreen,
    toast, say, tab, goTab, portfolioView, setPortfolioView,
  }), [theme, setTheme, privacy, togglePrivacy, secureScreen, toggleSecureScreen, toast, say, tab, goTab, portfolioView, setPortfolioView]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp buiten AppProvider');
  return v;
}

export const useColors = () => useApp().colors;
