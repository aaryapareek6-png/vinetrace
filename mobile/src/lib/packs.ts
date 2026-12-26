// What is in a box, and the sums on the buyer's packing list (the owner's own
// lists AI-004 and AI-062, Dec 2026). Pure: `node --test` runs it.

export type PackKind = 'PUNNET' | 'POUCH';

/** The owner, 22 Dec 2026: 10 punnets always; pouches depend on the box. */
const POUCHES: Record<string, number> = { '4.5': 6, '8.2': 14 };

export function packsPerBox(kind: PackKind | null, boxKg: number | null): number | null {
  if (kind === 'PUNNET') return 10;
  if (kind === 'POUCH' && boxKg !== null) return POUCHES[String(boxKg)] ?? null;
  return null;
}

/** "5 kg punnet", "CLAMSHELL", "4.5 kg पाउच": which kind of pack it is. */
export function packKind(text: string | null | undefined): PackKind | null {
  const s = text ?? '';
  if (/pouch|पाउच/i.test(s)) return 'POUCH';
  if (/punnet|clamshell|पनेट/i.test(s)) return 'PUNNET';
  return null;
}

/** "10x500" (packs x grams); only "14 pouches" when the grams are not a round number. */
export function inventoryText(kind: PackKind | null, boxKg: number | null): string {
  const n = packsPerBox(kind, boxKg);
  if (n === null) return '';
  const grams = boxKg === null ? NaN : Math.round((boxKg * 1000 * 100) / n) / 100;
  return Number.isInteger(grams) ? `${n}x${grams}` : `${n} ${kind === 'POUCH' ? 'pouches' : 'punnets'}`;
}

/** A starting value only (most boxes on the owner's lists); the card can say otherwise. */
export const defaultGrossKg = (netKg: number | null): number | null => (netKg === null ? null : r2(netKg + 0.5));

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface ListRow {
  position: string;
  cartons: number;
  /** Kg in / of ONE box. Null when not written. */
  netKg: number | null;
  grossKg: number | null;
  pack: string;
  size: string;
  label: string;
}

export function cargoTotals(rows: ListRow[]): { cartons: number; netKg: number; grossKg: number; noNet: number; noGross: number } {
  const t = { cartons: 0, netKg: 0, grossKg: 0, noNet: 0, noGross: 0 };
  for (const r of rows) {
    t.cartons += r.cartons;
    if (r.netKg === null) t.noNet += r.cartons;
    else t.netKg += r.cartons * r.netKg;
    if (r.grossKg === null) t.noGross += r.cartons;
    else t.grossKg += r.cartons * r.grossKg;
  }
  return { ...t, netKg: r2(t.netKg), grossKg: r2(t.grossKg) };
}

export interface SummaryRow {
  pack: string;
  size: string;
  label: string;
  pallets: number;
  cartons: number;
  netKg: number;
}

export function packSummary(rows: ListRow[]): SummaryRow[] {
  const by = new Map<string, SummaryRow & { on: Set<string> }>();
  for (const r of rows) {
    if (r.cartons === 0) continue;
    const k = [r.pack, r.size, r.label].join('|');
    const s = by.get(k) ?? { pack: r.pack, size: r.size, label: r.label, pallets: 0, cartons: 0, netKg: 0, on: new Set<string>() };
    s.on.add(r.position);
    s.cartons += r.cartons;
    s.netKg = r2(s.netKg + r.cartons * (r.netKg ?? 0));
    by.set(k, s);
  }
  return [...by.values()].map(({ on, ...s }) => ({ ...s, pallets: on.size }));
}

/** Pallets whose gross box weight differs from most boxes of the same pack and net weight: usually a typing slip. */
export function unevenGross(rows: ListRow[]): string[] {
  const groups = new Map<string, ListRow[]>();
  for (const r of rows) {
    if (r.netKg === null || r.grossKg === null) continue;
    const k = `${r.pack}|${r.netKg}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const odd: string[] = [];
  for (const g of groups.values()) {
    const count = new Map<number, number>();
    for (const r of g) count.set(r.grossKg!, (count.get(r.grossKg!) ?? 0) + 1);
    if (count.size < 2) continue;
    const usual = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
    for (const r of g) if (r.grossKg !== usual && !odd.includes(r.position)) odd.push(r.position);
  }
  return odd;
}

/** ISO week of a stored date ('YYYY-MM-DD'), the "load week" on the list. */
export function isoWeek(date: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
}

const EU = new Set(
  ('austria belgium bulgaria croatia cyprus czechia denmark estonia finland france germany greece hungary ireland italy latvia ' +
    'lithuania luxembourg malta netherlands holland poland portugal romania slovakia slovenia spain sweden europe eu').split(' ')
);

/** "EU" for EU countries, else the destination as written. */
export function targetMarket(destination: string): string {
  const s = destination.trim();
  return EU.has(s.toLowerCase().replace(/^the /, '')) || /^czech republic$/i.test(s) ? 'EU' : s;
}

export const SHIPPING_NEEDED = [
  'consignee', 'vessel_voyage', 'pol', 'pod', 'shipping_line', 'booking_ref', 'etd', 'eta', 'sender_ref',
  'rfid_seal_number', 'phytosanitary_cert_number', 'logger_1_id',
] as const;
export type ShippingCol = (typeof SHIPPING_NEEDED)[number];
export type RowGap = 'ggn' | 'variety' | 'harvested' | 'netKg' | 'grossKg' | 'label' | 'size';
const ROW_NEEDED: RowGap[] = ['ggn', 'variety', 'harvested', 'netKg', 'grossKg', 'label', 'size'];

/** Blank on the list if made now. Told, never blocked. */
export function missingForList(
  c: { [K in ShippingCol]?: string | null },
  rows: Array<{ [K in RowGap]: string | number | null }>
): { shipping: ShippingCol[]; rows: RowGap[] } {
  return {
    shipping: SHIPPING_NEEDED.filter((k) => !String(c[k] ?? '').trim()),
    rows: ROW_NEEDED.filter((k) => rows.some((r) => r[k] === null || r[k] === '')),
  };
}

/** Splits text into lines of about `max` letters, only at commas and line breaks. */
export function wrapAtCommas(text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\s*\n\s*/).filter(Boolean)) {
    let line = '';
    for (const part of para.replace(/,\s+/g, ",\n").split("\n")) {
      if (line && line.length + 1 + part.length > max) {
        out.push(line);
        line = part;
      } else line = line ? `${line} ${part}` : part;
    }
    out.push(line);
  }
  return out;
}
