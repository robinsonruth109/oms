import { getBangladeshDateInputValue } from "@/lib/bangladesh-time";
import { spendSignature } from "./csv-rows";

export const ALL_AD_ACCOUNTS = "ALL";
type UploadLike = {
  uploadDate: Date;
  scopeKey: string | null;
  items: readonly { campaignName: string; amountSpent: unknown }[];
};
type MetaLike = { spendDate: Date; adAccount: { id: string } };

// A CSV snapshot represents the complete day for the selected scope.
// Distinct CSV files for a scope/day are additive. An all-account CSV supersedes all Meta spend that day;
// an account snapshot supersedes only that account/day. Never sum overlapping
// CSV + Meta totals. Legacy uploads lack scope: use them only on uncovered days
// and deduplicate identical daily row multisets.
export function reconcileAdsSpend<M extends MetaLike, U extends UploadLike>(meta: readonly M[], uploads: readonly U[]) {
  const scopesByDay = new Map<string, Set<string>>();
  const metaDays = new Set(meta.map(row => getBangladeshDateInputValue(row.spendDate)));
  for (const upload of uploads) {
    if (!upload.scopeKey) continue;
    const day = getBangladeshDateInputValue(upload.uploadDate);
    const scopes = scopesByDay.get(day) || new Set<string>();
    scopes.add(upload.scopeKey);
    scopesByDay.set(day, scopes);
  }
  const seenLegacy = new Set<string>();
  const keptCsv = uploads.filter(upload => {
    const day = getBangladeshDateInputValue(upload.uploadDate);
    const scopes = scopesByDay.get(day);
    if (upload.scopeKey) return true;
    if (scopes?.size || metaDays.has(day)) return false;
    const key = day + ":" + spendSignature(upload.items);
    if (seenLegacy.has(key)) return false;
    seenLegacy.add(key);
    return true;
  });
  const keptMeta = meta.filter(row => {
    const scopes = scopesByDay.get(getBangladeshDateInputValue(row.spendDate));
    return !scopes?.has(ALL_AD_ACCOUNTS) && !scopes?.has(row.adAccount.id);
  });
  return { meta: keptMeta, csv: keptCsv, excludedMetaRows: meta.length - keptMeta.length, excludedCsvUploads: uploads.length - keptCsv.length };
}

// An existing legacy mapping uses sourceId; new mappings store every selected
// Source in the relation and keep sourceId as a compatibility pointer.
export function csvSourceIds(item: { sourceId: string | null; sources?: readonly { sourceId: string }[] }) {
  const ids = item.sources?.length ? item.sources.map(s => s.sourceId) : item.sourceId ? [item.sourceId] : [];
  return [...new Set(ids)].sort();
}
export function csvMappingSignature(parentId: string | null, sources: readonly string[], merchantId: string | null = null) {
  return JSON.stringify([parentId || "", merchantId || "", [...new Set(sources)].sort()]);
}
