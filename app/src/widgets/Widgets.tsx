// De widgets op je startscherm (ontwerp 5d). Android tekent ze zelf; daarom alleen de bouwstenen
// van react-native-android-widget (geen gewone React Native-onderdelen).
import { FlexWidget, OverlapWidget, SvgWidget, TextWidget } from 'react-native-android-widget';
import { gaugeSvg, ringSvg, sparkSvg, type WidgetView } from './model';

export const NAMES = ['MeridianGroot', 'MeridianTotaal', 'MeridianDoel', 'MeridianSmal', 'MeridianRij', 'MeridianMarkt'] as const;
export type WidgetName = (typeof NAMES)[number];

const SERIF = 'SourceSerif4_400Regular';
const SEMI = 'Manrope_600SemiBold';
const BOLD = 'Manrope_700Bold';
// Privé: zwart met goud, dezelfde kleuren als de app.
const INK = '#EFE9DC';
const GOLD = '#E2C78F';
const MUTED = '#A8A091';
const POS = '#7FD1A0';
const NEG = '#F0937F';
const RULE = 'rgba(226, 199, 143, 0.18)';

// Bijna zwart met een warme gloed rechtsboven en een dunne gouden rand.
const card = {
  backgroundGradient: { from: '#221D12', to: '#0C0B08', orientation: 'TR_BL' },
  borderWidth: 1,
  borderColor: 'rgba(226, 199, 143, 0.35)',
} as const;

function Caption({ text }: { text: string }) {
  return (
    <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
      <FlexWidget style={{ width: 14, height: 1, backgroundColor: GOLD, marginRight: 8 }} />
      <TextWidget text={text.toUpperCase()} style={{ fontSize: 10, fontFamily: BOLD, color: GOLD, letterSpacing: 0.14 }} />
    </FlexWidget>
  );
}

/** 4×2: belegd, dagverandering, grafiek van vandaag en de drie grootste bewegers. */
function Big({ v, w }: { v: WidgetView; w: number }) {
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, height: 'match_parent', width: 'match_parent', borderRadius: 22, padding: 16, flexDirection: 'column' }}>
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}>
        <Caption text="Belegd" />
        <TextWidget text={v.time} style={{ fontSize: 10, fontFamily: SEMI, color: MUTED }} />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent', marginTop: 8, flex: 1 }}>
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget text={v.total} style={{ fontSize: 26, fontFamily: SERIF, color: INK }} />
          <TextWidget text={v.deltaLine} style={{ fontSize: 11, fontFamily: SEMI, color: v.up ? POS : NEG, marginTop: 2 }} />
        </FlexWidget>
        <SvgWidget svg={sparkSvg(v.spark, Math.round(w * 0.32), 32)} style={{ width: Math.round(w * 0.32), height: 32 }} />
      </FlexWidget>
      <FlexWidget style={{ height: 1, width: 'match_parent', backgroundColor: RULE, marginVertical: 10 }} />
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', width: 'match_parent' }}>
        {v.movers.map((m) => (
          <FlexWidget key={m.tk} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <TextWidget text={m.tk} style={{ fontSize: 11, fontFamily: BOLD, color: INK, marginRight: 4 }} />
            <TextWidget text={m.pct} style={{ fontSize: 11, fontFamily: SEMI, color: m.up ? POS : NEG }} />
          </FlexWidget>
        ))}
      </FlexWidget>
    </FlexWidget>
  );
}

/** 2×2: totaal met grafiek. */
function Total({ v, w }: { v: WidgetView; w: number }) {
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, height: 'match_parent', width: 'match_parent', borderRadius: 22, padding: 14, flexDirection: 'column', justifyContent: 'space-between' }}>
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}>
        <TextWidget text="M" style={{ fontSize: 16, fontFamily: SERIF, color: INK }} />
        <TextWidget text="1D" style={{ fontSize: 10, fontFamily: SEMI, color: MUTED }} />
      </FlexWidget>
      <SvgWidget svg={sparkSvg(v.spark, Math.max(60, w - 28), 30)} style={{ width: Math.max(60, w - 28), height: 30 }} />
      <FlexWidget style={{ flexDirection: 'column' }}>
        <TextWidget text={v.total} style={{ fontSize: 22, fontFamily: SERIF, color: INK }} />
        <TextWidget text={v.pctText} style={{ fontSize: 11, fontFamily: SEMI, color: v.up ? POS : NEG, marginTop: 2 }} />
      </FlexWidget>
    </FlexWidget>
  );
}

/** 2×2: voortgang naar het FIRE-doel. */
function Goal({ v }: { v: WidgetView }) {
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, height: 'match_parent', width: 'match_parent', borderRadius: 22, padding: 12, flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between' }}>
      <FlexWidget style={{ width: 'match_parent' }}>
        <Caption text="FIRE-doel" />
      </FlexWidget>
      <OverlapWidget style={{ width: 72, height: 72 }}>
        <SvgWidget svg={ringSvg(v.fire.pct, 72)} style={{ width: 72, height: 72 }} />
        <FlexWidget style={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }}>
          <TextWidget text={`${Math.round(v.fire.pct)}%`} style={{ fontSize: 18, fontFamily: SERIF, color: INK }} />
        </FlexWidget>
      </OverlapWidget>
      <TextWidget text={v.fire.label} maxLines={2} style={{ fontSize: 10, fontFamily: SEMI, color: MUTED, textAlign: 'center' }} />
    </FlexWidget>
  );
}

/** 4×1: smal, voor naast andere widgets. */
function Slim({ v, w }: { v: WidgetView; w: number }) {
  const sw = Math.round(Math.min(110, w * 0.28));
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, height: 'match_parent', width: 'match_parent', borderRadius: 28, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TextWidget text="M" style={{ fontSize: 16, fontFamily: SERIF, color: INK, marginRight: 14 }} />
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget text={v.total} style={{ fontSize: 18, fontFamily: SERIF, color: INK }} />
          <TextWidget text={`Belegd · ${v.time}`} style={{ fontSize: 10, fontFamily: SEMI, color: MUTED }} />
        </FlexWidget>
      </FlexWidget>
      <SvgWidget svg={sparkSvg(v.spark, sw, 22)} style={{ width: sw, height: 22 }} />
      <FlexWidget style={{ backgroundColor: 'rgba(226, 199, 143, 0.12)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 }}>
        <TextWidget text={v.pctText} style={{ fontSize: 11, fontFamily: BOLD, color: v.up ? POS : NEG }} />
      </FlexWidget>
    </FlexWidget>
  );
}

/** 4×2: alles op een rij. Netto vermogen, belegd vandaag, deze maand en de volgende vaste last. */
function Row({ v }: { v: WidgetView }) {
  const cells: [string, string, string | null, `#${string}`][] = [
    ['Netto vermogen', v.net ?? v.total, null, INK],
    ['Belegd', v.total, v.pctText, v.up ? POS : NEG],
    ['Over deze maand', v.month?.left ?? '—', v.month ? `spaarquote ${v.month.rate}` : null, v.month ? (v.month.leftUp ? POS : NEG) : MUTED],
    ['Volgende afschrijving', v.nextBill?.amount ?? '—', v.nextBill ? `${v.nextBill.name} · ${v.nextBill.when}` : null, MUTED],
  ];
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, height: 'match_parent', width: 'match_parent', borderRadius: 22, padding: 16, flexDirection: 'column' }}>
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}>
        <Caption text="Alles op een rij" />
        <TextWidget text={v.time} style={{ fontSize: 10, fontFamily: SEMI, color: MUTED }} />
      </FlexWidget>
      {[0, 2].map((start) => (
        <FlexWidget key={start} style={{ flexDirection: 'row', width: 'match_parent', flex: 1, marginTop: 8 }}>
          {cells.slice(start, start + 2).map(([label, value, sub, color], i) => (
            <FlexWidget key={label} style={{ flex: 1, flexDirection: 'column', justifyContent: 'center', paddingLeft: i ? 12 : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: RULE }}>
              <TextWidget text={label} style={{ fontSize: 10, fontFamily: SEMI, color: MUTED }} />
              <TextWidget text={value} maxLines={1} style={{ fontSize: 18, fontFamily: SERIF, color: INK, marginTop: 2 }} />
              {sub ? <TextWidget text={sub} maxLines={1} style={{ fontSize: 10, fontFamily: SEMI, color, marginTop: 1 }} /> : null}
            </FlexWidget>
          ))}
        </FlexWidget>
      ))}
    </FlexWidget>
  );
}

/** 2×2: marktcyclus. Waar de S&P 500 en Bitcoin staan tussen angst en euforie. */
function Market({ v, w }: { v: WidgetView; w: number }) {
  const gw = Math.max(80, w - 28);
  return (
    <FlexWidget clickAction="OPEN_URI" clickActionData={{ uri: 'meridian://risico' }} style={{ ...card, height: 'match_parent', width: 'match_parent', borderRadius: 22, padding: 14, flexDirection: 'column', justifyContent: 'space-between' }}>
      <Caption text="Marktcyclus" />
      {v.markets.length ? v.markets.slice(0, 2).map((m) => (
        <FlexWidget key={m.name} style={{ flexDirection: 'column', width: 'match_parent' }}>
          <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', width: 'match_parent' }}>
            <TextWidget text={m.name} style={{ fontSize: 12, fontFamily: BOLD, color: INK }} />
            <TextWidget text={m.label} style={{ fontSize: 11, fontFamily: SEMI, color: GOLD }} />
          </FlexWidget>
          <SvgWidget svg={gaugeSvg(m.heat, gw)} style={{ width: gw, height: 14, marginTop: 4 }} />
          <TextWidget text={m.sub} style={{ fontSize: 10, fontFamily: SEMI, color: MUTED }} />
        </FlexWidget>
      )) : <TextWidget text="Nog geen marktgegevens" style={{ fontSize: 11, fontFamily: SEMI, color: MUTED }} />}
    </FlexWidget>
  );
}

/** Als de app (nog) niet gekoppeld is of de server niet bereikbaar was. */
function Message({ text }: { text: string }) {
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, height: 'match_parent', width: 'match_parent', borderRadius: 22, padding: 14, flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
      <TextWidget text="Meridian" style={{ fontSize: 16, fontFamily: SERIF, color: INK }} />
      <TextWidget text={text} maxLines={2} style={{ fontSize: 11, fontFamily: SEMI, color: MUTED, textAlign: 'center', marginTop: 4 }} />
    </FlexWidget>
  );
}

export function renderWidget(name: string, v: WidgetView | null, width: number, message = 'Open de app om te koppelen') {
  if (!v) return <Message text={message} />;
  switch (name) {
    case 'MeridianGroot': return <Big v={v} w={width} />;
    case 'MeridianDoel': return <Goal v={v} />;
    case 'MeridianSmal': return <Slim v={v} w={width} />;
    case 'MeridianRij': return <Row v={v} />;
    case 'MeridianMarkt': return <Market v={v} w={width} />;
    default: return <Total v={v} w={width} />;
  }
}
