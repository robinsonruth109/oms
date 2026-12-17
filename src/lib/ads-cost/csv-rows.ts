export type CsvSpendRow = { campaignName: string; amountSpent: number };
export type CsvDay = { date: string; rows: CsvSpendRow[]; totalAmount: number };

function day(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Use a valid YYYY-MM-DD reporting date.");
  const parsed = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new Error("Invalid reporting date: " + value);
  return value;
}

function cents(raw: string) {
  const cleaned = raw.trim().replace(/^\$\s*/, "").replace(/,/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) throw new Error("Invalid USD amount: " + raw);
  const n = Math.round(Number(cleaned) * 100);
  if (!Number.isSafeInteger(n) || n > 9999999999) throw new Error("USD amount is out of range.");
  return n;
}

// Input is CSV-parsed cells. Never use campaign names as unique IDs: exported
// reports can contain distinct campaigns with exactly the same name.
export function collectCsvDays(cells: string[][], fallbackDate: string): CsvDay[] {
  const header = (cells[0] || []).map(v => String(v).replace(/^\uFEFF/, "").trim().toLowerCase());
  const nameCol = header.findIndex(v => v === "campaign name" || v === "campaign" || v === "campaignname");
  const amountCol = header.findIndex(v => v === "amount spent (usd)" || v === "amount spent" || v === "amountspent" || v === "amount" || v === "spend");
  const startCol = header.indexOf("reporting starts");
  const endCol = header.indexOf("reporting ends");
  const dateCol = header.indexOf("date");
  if (nameCol < 0 || amountCol < 0) throw new Error("CSV needs Campaign name and Amount spent (USD) columns.");
  if ((startCol >= 0) !== (endCol >= 0)) throw new Error("Both Reporting starts and Reporting ends are required.");
  const groups = new Map<string, { rows: CsvSpendRow[]; cents: number }>();
  for (let i = 1; i < cells.length; i++) {
    const row = cells[i].map(v => String(v ?? "").trim());
    if (!row.some(Boolean)) continue;
    try {
      const name = row[nameCol] || "";
      if (!name || name.length > 191) throw new Error("Campaign name is missing or too long.");
      const date = day(startCol >= 0 ? row[startCol] || "" : dateCol >= 0 ? row[dateCol] || "" : fallbackDate);
      if (endCol >= 0 && day(row[endCol] || "") !== date) {
        throw new Error("The report contains a multi-day total. Export daily breakdown; costs cannot be assigned to individual days reliably.");
      }
      const cost = cents(row[amountCol] || "");
      const group = groups.get(date) || { rows: [], cents: 0 };
      group.rows.push({ campaignName: name, amountSpent: cost / 100 });
      group.cents += cost;
      if (group.cents > 9999999999) throw new Error("Daily total is out of range.");
      groups.set(date, group);
    } catch (error) {
      throw new Error("CSV row " + (i + 1) + ": " + (error instanceof Error ? error.message : "Invalid row."));
    }
  }
  if (!groups.size) throw new Error("No campaign rows found.");
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([date, g]) => ({
    date, rows: g.rows, totalAmount: g.cents / 100,
  }));
}

// An order-independent multiset signature, retaining duplicate-name rows.
export function spendSignature(rows: readonly { campaignName: string; amountSpent: unknown }[]) {
  return JSON.stringify(rows.map(row => JSON.stringify([row.campaignName.trim(), Math.round(Number(row.amountSpent) * 100)])).sort());
}
