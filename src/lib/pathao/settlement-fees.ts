// Pathao may export the fee as separate delivery/COD/return columns rather
// than a populated Total Fee. Preserve the explicit total when present; never
// add components to an already reported total.
type FeeInput = { deliveryFee?: unknown; codFee?: unknown; totalFee?: unknown; rawRow?: unknown };
type FeeSource = "TOTAL" | "COMPONENTS" | "MISSING";
export type PathaoSettlementFees = { deliveryFee: number; codFee: number; returnFee: number; totalFee: number; source: FeeSource };

const aliases = {
  delivery: ["delivery fee", "delivery charge", "delivery cost", "delivery fee amount", "delivery charge amount", "delivery fees", "delivery charges", "delivery fee bdt", "delivery fee including vat", "delivery fee incl vat", "shipping fee", "shipping charge"],
  cod: ["cod fee", "cod charge", "cod cost", "cod fee amount", "cod charge amount", "cod fees", "cod charges", "cash on delivery fee", "cash on delivery charge", "cash on delivery fees", "cod fee including vat", "cod fee incl vat"],
  returned: ["return fee", "return charge", "return cost", "return fee amount", "return charge amount", "return delivery fee", "return delivery charge", "return shipping fee", "return fees", "return charges"],
  final: ["final fee", "final fees", "final charge", "final charges", "final courier fee", "net courier fee", "net fee", "final fee amount"],
  total: ["total fee", "total fees", "total charge", "total charges", "total fee amount", "total charge amount", "total courier fee", "total courier charge", "total courier cost", "total delivery and cod fee", "total fees including vat", "total fee including vat", "total fee incl vat", "total charge including vat", "total charges including vat"],
} as const;

function key(value: string) {
  return value.replace(/^\uFEFF/, "").toLowerCase().replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(bdt|tk|taka|b d t)\b/g, " ").replace(/\s+/g, " ").trim();
}

function csvMoney(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let s = value.trim().replace(/(?:BDT|Taka|Tk\.?|৳)/gi, "").replace(/,/g, "").trim();
  if (/^\(.*\)$/.test(s)) s = "-" + s.slice(1, -1).trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function storedMoney(value: unknown) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function rawObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const outer = raw as Record<string, unknown>;
  const sheet = outer.paymentSheet;
  return sheet && typeof sheet === "object" && !Array.isArray(sheet)
    ? sheet as Record<string, unknown> : outer;
}

function round(n: number) { return Math.round((n + Number.EPSILON) * 100) / 100; }

export function resolvePathaoSettlementFees(input: FeeInput): PathaoSettlementFees {
  const fields = new Map(Object.entries(rawObject(input.rawRow)).map(([k,v]) => [key(k), v]));
  function read(names: readonly string[]): number | null {
    for (const name of names) {
      const n = csvMoney(fields.get(key(name)));
      if (n !== null) return n;
    }
    return null;
  }
  const rawDelivery = read(aliases.delivery);
  const rawCod = read(aliases.cod);
  const rawReturn = read(aliases.returned);
  const rawFinal = read(aliases.final);
  const rawTotal = read(aliases.total);
  const savedDelivery = storedMoney(input.deliveryFee);
  const savedCod = storedMoney(input.codFee);
  const savedTotal = storedMoney(input.totalFee);
  // Historical imports wrote 0 for missing or unrecognized columns. Recover
  // nonzero parsed values from the saved payment sheet, without a re-upload.
  const deliveryFee = savedDelivery !== 0 ? savedDelivery : rawDelivery ?? 0;
  const codFee = savedCod !== 0 ? savedCod : rawCod ?? 0;
  const returnFee = rawReturn ?? 0;
  // Current Pathao paid-invoice exports call the discounted, payable charge
  // Final_Fee. It is authoritative even if the gross components differ.
  if (rawFinal !== null) return { deliveryFee, codFee, returnFee, totalFee: rawFinal, source: "TOTAL" };
  if (rawTotal !== null || savedTotal !== 0) {
    return { deliveryFee, codFee, returnFee, totalFee: rawTotal ?? savedTotal, source: "TOTAL" };
  }
  const known = rawDelivery !== null || rawCod !== null || rawReturn !== null || savedDelivery !== 0 || savedCod !== 0;
  return { deliveryFee, codFee, returnFee, totalFee: round(deliveryFee + codFee + returnFee), source: known ? "COMPONENTS" : "MISSING" };
}

// Paid-invoice files use "Invoice type", not "Order status". A return
// invoice is return evidence; a delivery invoice by itself does not prove
// full customer delivery (some have Collected_Amount = 0).
export function pathaoInvoiceType(raw: unknown): string | null {
  for (const [name,value] of Object.entries(rawObject(raw))) {
    if (key(name) === "invoice type" && typeof value === "string") return value.trim() || null;
  }
  return null;
}
