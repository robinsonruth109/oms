export const META_SYNC_WINDOW_DAYS = 31;
const DAY_MS = 86400000;

export function parseMetaSyncDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Dates must use YYYY-MM-DD.");
  }
  const date = new Date(value + "T00:00:00.000Z");
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error("Invalid sync date.");
  }
  return date;
}

// Inclusive UTC calendar-day windows; no gaps or overlap at month/year boundaries.
export function splitMetaSyncRange(fromDate: string, toDate: string) {
  const from = parseMetaSyncDate(fromDate).getTime();
  const to = parseMetaSyncDate(toDate).getTime();
  if (from > to) throw new Error("From date cannot be after To date.");
  const windows: { fromDate: string; toDate: string }[] = [];
  for (let start = from; start <= to; start += META_SYNC_WINDOW_DAYS * DAY_MS) {
    const end = Math.min(start + (META_SYNC_WINDOW_DAYS - 1) * DAY_MS, to);
    windows.push({
      fromDate: new Date(start).toISOString().slice(0, 10),
      toDate: new Date(end).toISOString().slice(0, 10),
    });
  }
  return windows;
}
