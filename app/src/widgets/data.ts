// Gegevens voor de widgets ophalen bij je server. Werkt ook als de app dicht is (Android
// start dan alleen dit stukje JavaScript). Lukt het niet, dan de laatst bewaarde stand.
import { totals, saveRate } from '../lib/activity';
import { getBankSummary, getCycle, getHistory, getPortfolio, getRecurring, type ServerConfig } from '../lib/api';
import { balance } from '../lib/balance';
import { reading } from '../lib/cycle';
import { getItem, KEYS, setItem } from '../lib/storage';
import { downsample, topMovers, view, type Goals, type WidgetData, type WidgetView } from './model';

export type WidgetResult = { view: WidgetView | null; message?: string };

async function storedServer(): Promise<ServerConfig | null> {
  const raw = await getItem(KEYS.server);
  return raw ? (JSON.parse(raw) as ServerConfig) : null;
}

export async function loadWidgetData(cfg?: ServerConfig | null): Promise<WidgetResult> {
  const server = cfg ?? (await storedServer());
  if (!server) return { view: null, message: 'Open de app om te koppelen' };
  const privacy = (await getItem(KEYS.privacy)) === 'on';
  let data: WidgetData | null = null;
  try {
    const p = await getPortfolio(server);
    // De rest mag mislukken: dan laat die widget een streepje zien.
    const [hist, bank, fixed, markets] = await Promise.all([
      getHistory(server, '1D').catch(() => []),
      getBankSummary(server, 1).catch(() => null),
      getRecurring(server).catch(() => null),
      getCycle(server).catch(() => []),
    ]);
    const month = bank?.months.find((m) => m.month === bank.current);
    const today = new Date().toISOString().slice(0, 10);
    const bill = fixed?.items.filter((i) => i.next && i.next >= today).sort((a, b) => a.next!.localeCompare(b.next!))[0];
    data = {
      total: p.total,
      delta: p.dayChange,
      at: Date.now(),
      spark: downsample(hist.map((x) => Math.round(x.v))),
      movers: topMovers(p.positions),
      net: balance(p.positions, p.outside).net,
      month: month ? { left: totals(month).left, rate: saveRate(totals(month)) } : null,
      nextBill: bill ? { name: bill.name, date: bill.next!, amount: bill.amount } : null,
      markets: markets.map((m) => {
        const r = reading(m);
        return { name: m.name, label: r.label, heat: r.heat, drawdown: m.drawdown };
      }),
    };
    await setItem(KEYS.widget, JSON.stringify(data)).catch(() => {});
  } catch {
    const raw = await getItem(KEYS.widget).catch(() => null);
    if (raw) data = JSON.parse(raw) as WidgetData;
  }
  if (!data) return { view: null, message: 'Server niet bereikbaar' };
  const profile = await getItem(KEYS.profile).catch(() => null);
  return { view: view(data, privacy, profile ? (JSON.parse(profile) as Goals) : undefined) };
}
