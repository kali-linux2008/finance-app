// Kaart in de stijl van Meridian Privé: zacht verloop, ronde hoeken, een haarlijn. Met `gold` krijgt hij
// dezelfde gouden lijst als de vermogenskaart, voor wat er echt toe doet (zoals je briefing).
import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { useColors } from '../state/app';
import { Pressy } from './motion';

type Props = { children: ReactNode; gold?: boolean; onPress?: () => void; style?: ViewStyle; inner?: ViewStyle; label?: string };

export function Card({ children, gold, onPress, style, inner, label }: Props) {
  const c = useColors();
  const body: ViewStyle = { padding: 20, borderRadius: gold ? 19 : 20, backgroundImage: c.surfaceGrad, ...(gold ? {} : { borderWidth: 1, borderColor: c.line }), ...inner };
  const outer: ViewStyle = { marginHorizontal: 16, borderRadius: 20, boxShadow: '0 18px 36px -24px rgba(0,0,0,0.9)', ...(gold ? { padding: 1, backgroundImage: c.heroFrame } : {}), ...style };
  if (onPress) {
    return (
      <Pressy onPress={onPress} style={outer} accessibilityLabel={label}>
        <View style={body}>{children}</View>
      </Pressy>
    );
  }
  return (
    <View style={outer} accessibilityLabel={label}>
      <View style={body}>{children}</View>
    </View>
  );
}
