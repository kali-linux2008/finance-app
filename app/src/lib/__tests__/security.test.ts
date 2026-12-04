import { connectionSafety, SAFETY_TEXT, seenLabel } from '../security';

describe('verbinding', () => {
  it('herkent versleutelde en onversleutelde adressen', () => {
    expect(connectionSafety('https://meridian.example.nl')).toBe('https');
    expect(connectionSafety('http://100.64.10.20:8000')).toBe('tailscale');
    expect(connectionSafety('http://server.tail1234.ts.net:8000')).toBe('tailscale');
    expect(connectionSafety('http://192.168.1.20:8000')).toBe('lan');
    expect(connectionSafety('http://10.0.0.5:8000')).toBe('lan');
    expect(connectionSafety('http://172.20.1.1:8000')).toBe('lan');
    expect(connectionSafety('http://100.200.1.1:8000')).toBe('open');
    expect(connectionSafety('http://83.12.4.5:8000')).toBe('open');
    expect(connectionSafety('http://localhost:8000')).toBe('local');
    expect(connectionSafety('geen adres')).toBe('open');
    expect(SAFETY_TEXT.lan.ok).toBe(false);
  });

  it('zegt wanneer een telefoon voor het laatst iets vroeg', () => {
    const now = Date.UTC(2026, 11, 4, 12);
    expect(seenLabel(null, now)).toBe('nog nooit gebruikt');
    expect(seenLabel(now / 1000 - 3600, now)).toBe('vandaag gebruikt');
    expect(seenLabel(now / 1000 - 86_400 * 1.5, now)).toBe('gisteren gebruikt');
    expect(seenLabel(now / 1000 - 86_400 * 5, now)).toBe('5 dagen geleden gebruikt');
    expect(seenLabel(Date.UTC(2026, 2, 12, 12) / 1000, now)).toBe('laatst 12 mrt');
  });
});
