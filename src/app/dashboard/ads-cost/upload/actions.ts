"use server";

import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { bangladeshDateStartUtc, bangladeshDateEndUtc } from "@/lib/bangladesh-time";
import { collectCsvDays, spendSignature } from "@/lib/ads-cost/csv-rows";
import { ALL_AD_ACCOUNTS } from "@/lib/ads-cost/accounting";

type ActionResult = { success: boolean; message: string };
async function isAdmin() {
  const session = await getServerSession(authOptions);
  return session?.user?.role === "ADMIN";
}
function refreshCosts() {
  revalidatePath("/dashboard/ads-cost/upload");
  revalidatePath("/dashboard/ads-cost/report");
  revalidatePath("/dashboard/profit-margin");
}

export async function saveAdsCostUpload(payload: {
  fileName: string;
  csvText: string;
  fallbackDate: string;
  scopeKey: string;
}): Promise<ActionResult> {
  if (!(await isAdmin())) return { success: false, message: "Unauthorized action." };
  try {
    const fileName = String(payload.fileName || "").trim().slice(0, 191);
    const csvText = String(payload.csvText || "");
    const scopeKey = String(payload.scopeKey || "").trim();
    if (!fileName.toLowerCase().endsWith(".csv") || !csvText || Buffer.byteLength(csvText, "utf8") > 500000) {
      throw new Error("Select a CSV file of at most 500 KB.");
    }
    if (!scopeKey || (scopeKey !== ALL_AD_ACCOUNTS && !(await prisma.metaAdAccount.findUnique({ where: { id: scopeKey }, select: { id: true } })))) {
      throw new Error("Select the ad-account coverage of this complete daily report.");
    }
    const cells = parse(csvText, { bom: true, skip_empty_lines: true, relax_column_count: false }) as string[][];
    const days = collectCsvDays(cells, String(payload.fallbackDate || ""));
    const result = await prisma.$transaction(async tx => {
      let inserted = 0, duplicates = 0;
      for (const day of days) {
        const contentHash = createHash("sha256").update(spendSignature(day.rows)).digest("hex");
        const existing = await tx.adsCostUpload.findMany({
          where: { uploadDate: { gte: bangladeshDateStartUtc(day.date), lte: bangladeshDateEndUtc(day.date) }, scopeKey: { not: null } },
          select: { id: true, scopeKey: true, contentHash: true },
        });
        const sameScope = existing.find(row => row.scopeKey === scopeKey);
        if (sameScope?.contentHash === contentHash) { duplicates++; continue; }
        if (sameScope || existing.some(row => row.scopeKey === ALL_AD_ACCOUNTS || scopeKey === ALL_AD_ACCOUNTS)) {
          throw new Error(day.date + ": a different or overlapping daily CSV snapshot already exists. Review the uploaded files before replacing it.");
        }
        await tx.adsCostUpload.create({
          data: {
            uploadDate: bangladeshDateStartUtc(day.date), fileName, scopeKey, contentHash,
            totalAmount: day.totalAmount,
            items: { create: day.rows.map(row => ({ campaignName: row.campaignName, amountSpent: row.amountSpent })) },
          },
        });
        inserted += day.rows.length;
      }
      return { inserted, duplicates };
    }, { isolationLevel: "Serializable", timeout: 30000 });
    refreshCosts();
    return { success: true, message: fileName + ": " + result.inserted + " unmapped campaign rows imported across " + (days.length - result.duplicates) + " day(s). " + result.duplicates + " duplicate day(s) skipped." };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "Failed to import CSV." };
  }
}

export async function saveAdsCostMappings(input: { id: string; productParentId: string; sourceId: string }[]): Promise<ActionResult> {
  if (!(await isAdmin())) return { success: false, message: "Unauthorized action." };
  try {
    if (!Array.isArray(input) || !input.length || input.length > 1000) throw new Error("Select 1–1000 mapping changes.");
    const rows = [...new Map(input.map(r => [String(r.id), { id: String(r.id), productParentId: String(r.productParentId || "").trim(), sourceId: String(r.sourceId || "").trim() }])).values()];
    if (rows.some(r => Boolean(r.productParentId) !== Boolean(r.sourceId))) throw new Error("Choose both Product Parent and Source, or clear both to unmap.");
    const parentIds = [...new Set(rows.map(r => r.productParentId).filter(Boolean))];
    const sourceIds = [...new Set(rows.map(r => r.sourceId).filter(Boolean))];
    const [parents, sources] = await Promise.all([
      prisma.productParent.count({ where: { id: { in: parentIds } } }),
      prisma.orderSource.count({ where: { id: { in: sourceIds } } }),
    ]);
    if (parents !== parentIds.length || sources !== sourceIds.length) throw new Error("A selected Product Parent or Source no longer exists.");
    await prisma.$transaction(rows.map(r => prisma.adsCostItem.update({
      where: { id: r.id },
      data: { productParentId: r.productParentId || null, sourceId: r.sourceId || null },
    })));
    refreshCosts();
    return { success: true, message: rows.length + " campaign mapping(s) saved. Costs are unchanged." };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "Failed to save mappings." };
  }
}

export async function deleteAdsCostUpload(uploadId: string): Promise<ActionResult> {
  if (!(await isAdmin())) return { success: false, message: "Unauthorized action." };
  try {
    await prisma.adsCostUpload.delete({ where: { id: String(uploadId || "").trim() } });
    refreshCosts();
    return { success: true, message: "Upload deleted and reports recalculated." };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "Failed to delete upload." };
  }
}
