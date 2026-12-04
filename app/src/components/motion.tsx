// Animaties uit het ontwerp: scherm schuift in, regels verschijnen na elkaar, grafiek tekent zich.
// Staat "Animaties verwijderen" aan in Android (toegankelijkheid), dan staat alles meteen op zijn plek.
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, View, type PressableProps, type ViewStyle } from 'react-native';
import { motion } from '../theme/tokens';

const OUT = Easing.bezier(0.2, 0.8, 0.2, 1);

// Eén keer opvragen en daarna bijhouden; elk onderdeel leest dezelfde waarde.
let reduced = false;
const listeners = new Set<(v: boolean) => void>();
AccessibilityInfo.isReduceMotionEnabled?.().then((v) => {
  reduced = v;
  listeners.forEach((l) => l(v));
}).catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => {
  reduced = v;
  listeners.forEach((l) => l(v));
});

/** true als de gebruiker minder beweging wil (Android: Animaties verwijderen). */
export function useReducedMotion(): boolean {
  const [v, setV] = useState(reduced);
  useEffect(() => {
    listeners.add(setV);
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
}

/** translateX 28px → 0 + vervagen, 400ms. */
export function ScreenIn({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const [k] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    Animated.timing(k, { toValue: 1, duration: reduced ? 0 : motion.screenIn, easing: OUT, useNativeDriver: true }).start();
  }, [k]);
  const translateX = k.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  return <Animated.View style={[{ flex: 1, opacity: k, transform: [{ translateX }] }, style]}>{children}</Animated.View>;
}

/** Lijstregel die 14px omhoog schuift en invaagt; `index` bepaalt de vertraging (max. 12 regels). */
export function FadeUp({ children, index = 0, step = motion.rowStagger, style }: { children: ReactNode; index?: number; step?: number; style?: ViewStyle }) {
  const [k] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    if (reduced) return;
    Animated.timing(k, { toValue: 1, duration: motion.rowDuration, delay: Math.min(index, motion.maxRows) * step, easing: OUT, useNativeDriver: true }).start();
  }, [k, index, step]);
  const translateY = k.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  return <Animated.View style={[{ opacity: k, transform: [{ translateY }] }, style]}>{children}</Animated.View>;
}

/** Telt op van 0 naar 1 met ease-out quart (voor het hero-totaal). Start opnieuw als `key` verandert. */
export function useCountUp(duration = motion.countUp, key: unknown = 0): number {
  const [v, setV] = useState(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    const t0 = Date.now();
    const step = () => {
      const k = Math.min((Date.now() - t0) / duration, 1);
      setV(1 - Math.pow(1 - k, 4));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [duration, key]);
  return v;
}

/** Breedte van 0 → 100% (clip), zodat een grafiek zich van links naar rechts tekent. */
export function useReveal(key: unknown): Animated.Value {
  const [k] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      k.setValue(1);
      return;
    }
    k.setValue(0);
    Animated.timing(k, { toValue: 1, duration: motion.chartDraw, easing: Easing.bezier(0.3, 0.7, 0.2, 1), useNativeDriver: false }).start();
  }, [k, key]);
  return k;
}

/**
 * Knop of kaart die bij aanraken iets indeukt (98%) en veert terug, met een lichte tik.
 * Gebruik in plaats van Pressable voor kaarten en rijen die je naar een ander scherm brengen.
 */
export function Pressy({ children, style, onPress, haptic = true, ...rest }: Omit<PressableProps, 'style' | 'children'> & { children: ReactNode; style?: ViewStyle; haptic?: boolean }) {
  const [k] = useState(() => new Animated.Value(1));
  const to = (v: number) => {
    if (reduced) return;
    Animated.spring(k, { toValue: v, useNativeDriver: true, speed: 40, bounciness: v === 1 ? 6 : 0 }).start();
  };
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      onPressIn={(e) => {
        to(0.98);
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        to(1);
        rest.onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic && Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
        onPress?.(e);
      }}
    >
      <Animated.View style={[style, { transform: [{ scale: k }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/** Voortgangsbalk die bij verschijnen van links naar rechts groeit tot `frac` (0..1). */
export function GrowBar({ frac, color, track, height = 4, delay = 120, style }: { frac: number; color: string; track: string; height?: number; delay?: number; style?: ViewStyle }) {
  const target = Math.max(0, Math.min(frac, 1));
  const [k] = useState(() => new Animated.Value(reduced ? target : 0));
  useEffect(() => {
    if (reduced) {
      k.setValue(target);
      return;
    }
    Animated.timing(k, { toValue: target, duration: 900, delay, easing: OUT, useNativeDriver: false }).start();
  }, [k, target, delay]);
  const width = k.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={[{ height, borderRadius: height / 2, backgroundColor: track, overflow: 'hidden' }, style]}>
      <Animated.View style={{ width, height: '100%', borderRadius: height / 2, backgroundColor: color }} />
    </View>
  );
}

/** Laadplaatje: rustige gouden glans over grijze blokken, in plaats van een draaiend rondje. */
export function Shimmer({ rows = 3, color, style }: { rows?: number; color: string; style?: ViewStyle }) {
  const [k] = useState(() => new Animated.Value(0));
  const loop = useRef<Animated.CompositeAnimation | null>(null);
  useEffect(() => {
    if (reduced) return;
    loop.current = Animated.loop(Animated.sequence([
      Animated.timing(k, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(k, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.current.start();
    return () => loop.current?.stop();
  }, [k]);
  const opacity = k.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.8] });
  return (
    <View style={[{ gap: 14 }, style]} accessibilityLabel="Laden" accessibilityRole="progressbar">
      {Array.from({ length: rows }, (_, i) => (
        <Animated.View key={i} style={{ opacity, gap: 8 }}>
          <View style={{ height: 10, width: `${40 + ((i * 23) % 30)}%`, borderRadius: 2, backgroundColor: color }} />
          <View style={{ height: 16, width: `${70 - ((i * 17) % 25)}%`, borderRadius: 2, backgroundColor: color }} />
        </Animated.View>
      ))}
    </View>
  );
}
