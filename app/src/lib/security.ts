// Hoe veilig de verbinding met je server is, in gewone taal. Puur, zodat het te testen is.

export type Safety = 'https' | 'tailscale' | 'local' | 'lan' | 'open';

export function connectionSafety(url: string): Safety {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'open';
  }
  if (u.protocol === 'https:') return 'https';
  const host = u.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return 'local';
  if (host.endsWith('.ts.net')) return 'tailscale';
  const p = host.split('.').map(Number);
  if (p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return 'tailscale'; // 100.64.0.0/10, versleuteld door Tailscale
    if (p[0] === 10 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31)) return 'lan';
  }
  return 'open';
}

export const SAFETY_TEXT: Record<Safety, { ok: boolean; title: string; text: string }> = {
  https: { ok: true, title: 'Versleuteld (HTTPS)', text: 'Niemand onderweg kan je gegevens lezen.' },
  tailscale: { ok: true, title: 'Versleuteld via Tailscale', text: 'Je verbinding loopt door je eigen versleutelde netwerk.' },
  local: { ok: true, title: 'Op dit apparaat', text: 'De verbinding verlaat dit apparaat niet.' },
  lan: {
    ok: false, title: 'Onversleuteld op je thuisnetwerk',
    text: 'Iemand op hetzelfde wifi-netwerk zou mee kunnen kijken. Koppel liever via je Tailscale-adres (100.…) of HTTPS.',
  },
  open: {
    ok: false, title: 'Onversleuteld via internet',
    text: 'Je gegevens gaan leesbaar over internet. Gebruik Tailscale of HTTPS voordat je verder gaat.',
  },
};

/** "vandaag", "gisteren", "3 dagen geleden", "12 mrt". */
export function seenLabel(at: number | null, now = Date.now()): string {
  if (!at) return 'nog nooit gebruikt';
  const days = Math.floor((now - at * 1000) / 86_400_000);
  if (days <= 0) return 'vandaag gebruikt';
  if (days === 1) return 'gisteren gebruikt';
  if (days < 30) return `${days} dagen geleden gebruikt`;
  const d = new Date(at * 1000);
  return `laatst ${d.getDate()} ${['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'][d.getMonth()]}`;
}
