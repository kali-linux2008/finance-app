"""Voorbeeldplaatjes van de widgets (die je ziet als je een widget kiest), in de Privé-stijl.

Gebruik (Pillow nodig):  python3 scripts/widget-previews.py
Schrijft naar assets/widgets/. Draai opnieuw na een wijziging in src/widgets/Widgets.tsx.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "node_modules" / "@expo-google-fonts"
OUT = ROOT / "assets" / "widgets"
S = 2  # alles op dubbele grootte voor scherpe randen

BG_TOP, BG_BOTTOM = (34, 29, 18), (12, 11, 8)
INK, GOLD, MUTED = (239, 233, 220), (226, 199, 143), (168, 160, 145)
POS, NEG = (127, 209, 160), (240, 147, 127)
RULE = (62, 55, 40)


def font(kind: str, size: float) -> ImageFont.FreeTypeFont:
    path = {
        "serif": FONTS / "source-serif-4" / "400Regular" / "SourceSerif4_400Regular.ttf",
        "semi": FONTS / "manrope" / "600SemiBold" / "Manrope_600SemiBold.ttf",
        "bold": FONTS / "manrope" / "700Bold" / "Manrope_700Bold.ttf",
    }[kind]
    return ImageFont.truetype(str(path), int(size * S))


def card(w: int, h: int, radius: int = 22) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    W, H = w * S, h * S
    grad = Image.new("RGB", (W, H))
    px = grad.load()
    for y in range(H):
        for x in range(W):
            t = min(1.0, max(0.0, ((W - x) / W + y / H) / 2))  # rechtsboven warm, linksonder zwart
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(BG_TOP, BG_BOTTOM))
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, W - 1, H - 1), radius * S, fill=255)
    img = Image.new("RGB", (W, H), (0, 0, 0))
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, W - 1, H - 1), radius * S, outline=(110, 98, 72), width=S)
    return img, d


def text(d, xy, s, f, fill):
    d.text((xy[0] * S, xy[1] * S), s, font=f, fill=fill)


def caption(d, x, y, s):
    d.line((x * S, (y + 7) * S, (x + 14) * S, (y + 7) * S), fill=GOLD, width=S)
    text(d, (x + 22, y), s.upper(), font("bold", 10), GOLD)


def spark(d, x, y, w, h, pts=(3, 4, 3.6, 5, 4.4, 6, 5.5, 7, 6.6, 8.2, 7.8, 9)):
    mn, mx = min(pts), max(pts)
    coords = [((x + i / (len(pts) - 1) * w) * S, (y + h - (v - mn) / (mx - mn) * h) * S) for i, v in enumerate(pts)]
    d.line(coords, fill=GOLD, width=int(1.5 * S), joint="curve")


def save(img: Image.Image, name: str, w: int, h: int):
    img.resize((w * 2, h * 2 + (2 if h > 100 and w < 200 else 0)), Image.LANCZOS).save(OUT / name)


def big():
    w, h = 352, 177
    img, d = card(w, h)
    caption(d, 16, 14, "Belegd")
    text(d, (w - 46, 14), "09:41", font("semi", 10), MUTED)
    text(d, (16, 36), "€ 64.830", font("serif", 26), INK)
    text(d, (16, 72), "+€ 412 · +0,64% vandaag", font("semi", 11), POS)
    spark(d, w - 130, 44, 112, 32)
    d.line((16 * S, 104 * S, (w - 16) * S, 104 * S), fill=RULE, width=S)
    for i, (tk, p, c) in enumerate((("ASML", "+1,84%", POS), ("BTC", "−0,52%", NEG), ("AAPL", "−0,42%", NEG))):
        x = 16 + i * 112
        text(d, (x, 118), tk, font("bold", 11), INK)
        text(d, (x + 40, 118), p, font("semi", 11), c)
    save(img, "groot.png", w, h)


def total():
    w, h = 168, 169
    img, d = card(w, h)
    text(d, (14, 10), "M", font("serif", 16), INK)
    text(d, (w - 28, 14), "1D", font("semi", 10), MUTED)
    spark(d, 14, 52, w - 28, 30)
    text(d, (14, 100), "€ 64.830", font("serif", 22), INK)
    text(d, (14, 134), "+0,64%", font("semi", 11), POS)
    save(img, "totaal.png", w, h)


def goal():
    w, h = 168, 169
    img, d = card(w, h)
    caption(d, 12, 12, "FIRE-doel")
    cx, cy, r = w / 2, 82, 32
    d.ellipse(((cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S), outline=(70, 62, 44), width=5 * S)
    d.arc(((cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S), -90, -90 + 360 * 0.13, fill=GOLD, width=5 * S)
    f = font("serif", 18)
    tw = d.textlength("13%", font=f) / S
    text(d, (cx - tw / 2, cy - 12), "13%", f, INK)
    f2 = font("semi", 10)
    s = "€ 64.830 van € 500k · 2045"
    text(d, (w / 2 - d.textlength(s, font=f2) / S / 2, 136), s, f2, MUTED)
    save(img, "doel.png", w, h)


def slim():
    w, h = 352, 77
    img, d = card(w, h, radius=28)
    text(d, (16, 24), "M", font("serif", 16), INK)
    text(d, (46, 16), "€ 64.830", font("serif", 18), INK)
    text(d, (46, 42), "Belegd · 09:41", font("semi", 10), MUTED)
    spark(d, 150, 28, 100, 22)
    d.rounded_rectangle(((w - 84) * S, 24 * S, (w - 16) * S, 52 * S), 14 * S, fill=(50, 44, 30))
    text(d, (w - 76, 30), "+0,64%", font("bold", 11), POS)
    save(img, "smal.png", w, h)


def row():
    w, h = 352, 177
    img, d = card(w, h)
    caption(d, 16, 14, "Alles op een rij")
    text(d, (w - 46, 14), "09:41", font("semi", 10), MUTED)
    cells = [("Netto vermogen", "€ 133.330", None, INK), ("Belegd", "€ 64.830", "+0,64%", POS),
             ("Over deze maand", "+€ 526", "spaarquote 46%", POS), ("Volgende afschrijving", "€ 15,99", "Netflix · 3 dec", MUTED)]
    for i, (label, value, sub, c) in enumerate(cells):
        col, line = i % 2, i // 2
        x, y = 16 + col * 168, 40 + line * 66
        if col:
            d.line(((x - 12) * S, (y + 2) * S, (x - 12) * S, (y + 52) * S), fill=RULE, width=S)
        text(d, (x, y), label, font("semi", 10), MUTED)
        text(d, (x, y + 14), value, font("serif", 18), INK)
        if sub:
            text(d, (x, y + 39), sub, font("semi", 10), c)
    save(img, "rij.png", w, h)


def gauge(d, x, y, w, heat):
    stops = [(0, (143, 168, 216)), (0.35, POS), (0.65, MUTED), (1, NEG)]
    for i in range(int(w * S)):
        t = i / (w * S)
        for (a, ca), (b, cb) in zip(stops, stops[1:]):
            if a <= t <= b:
                f = (t - a) / (b - a)
                col = tuple(round((p + (q - p) * f) * 0.6 + 12 * 0.4) for p, q in zip(ca, cb))
                d.line(((x * S + i), (y + 5) * S, (x * S + i), (y + 9) * S), fill=col)
                break
    cx = x + heat * w
    d.ellipse(((cx - 5) * S, (y + 2) * S, (cx + 5) * S, (y + 12) * S), fill=(12, 11, 8), outline=GOLD, width=2 * S)


def market():
    w, h = 168, 169
    img, d = card(w, h)
    caption(d, 14, 14, "Marktcyclus")
    for i, (name, label, heat, sub) in enumerate((("S&P 500", "Normaal", 0.62, "2% onder de top"), ("Bitcoin", "Correctie", 0.34, "27% onder de top"))):
        y = 44 + i * 60
        text(d, (14, y), name, font("bold", 12), INK)
        f = font("semi", 11)
        text(d, (w - 14 - d.textlength(label, font=f) / S, y), label, f, GOLD)
        gauge(d, 14, y + 18, w - 28, heat)
        text(d, (14, y + 36), sub, font("semi", 10), MUTED)
    save(img, "markt.png", w, h)


if __name__ == "__main__":
    for fn in (big, total, goal, slim, row, market):
        fn()
    print("Klaar:", ", ".join(sorted(p.name for p in OUT.glob("*.png"))))
