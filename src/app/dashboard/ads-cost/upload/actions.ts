"use server";

import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { bangladeshDateStartUtc, bangladeshDateEndUtc } from "@/lib/bangladesh-time";
import { collectCsvDays, spendSignature } from "@/lib/ads-cost/csv-rows";
import { ALL_AD_ACCOUNTS, csvSourceIds, csvMappingSignature } from "@/lib/ads-cost/accounting";
import { cleanupAdsReportGroup } from "@/lib/ads-cost/report-groups";

type ActionResult = { success: boolean; message: string };
async function isAdmin() {
  const session = await getServerSession(authOptions);
  return session?.user?.role === "ADMIN";
}
function refreshCosts() {
  revalidatePath("/dashboard/ads-cost/upload");
  revalidatePath("/dashboard/ads-cost/report");
  revalidatePath("/dashboard/profit-margin");
  revalidatePath("/dashboard/ads-cost/sync");
  revalidatePath("/dashboard/merchant");
  revalidatePath("/dashboard/merchant/profit-loss");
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
      throw new Error("Select the ad-account coverage for this report.");
    }
    const cells = parse(csvText, { bom: true, skip_empty_lines: true, relax_column_count: false }) as string[][];
    const days = collectCsvDays(cells, String(payload.fallbackDate || ""));
    const result = await prisma.$transaction(async tx => {
      let inserted = 0, duplicates = 0;
      for (const day of days) {
        const contentHash = createHash("sha256").update(spendSignature(day.rows)).digest("hex");
        const existing = await tx.adsCostUpload.findFirst({
          where: { uploadDate: { gte: bangladeshDateStartUtc(day.date), lte: bangladeshDateEndUtc(day.date) }, scopeKey, contentHash },
          select: { id: true },
        });
        if (existing) { duplicates++; continue; }
        // Distinct CSV exports on the same day and account are additive.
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

type MappingInput = { id: string; productParentId: string; sourceIds: string[]; mainMerchantId: string; partialMerchantId: string; partialAmountUsd: number };
const cleanIds = (ids: string[]) => [...new Set((Array.isArray(ids) ? ids : []).map(id => String(id).trim()).filter(Boolean))].sort();

export async function saveAdsCostMappings(input: MappingInput[]): Promise<ActionResult> {
  if (!(await isAdmin())) return { success: false, message: "Unauthorized action." };
  try {
    if (!Array.isArray(input) || !input.length || input.length > 1000) throw new Error("Select 1–1000 mapping changes.");
    const rows = [...new Map(input.map(r => [String(r.id), { id: String(r.id), productParentId: String(r.productParentId || "").trim(), sourceIds: cleanIds(r.sourceIds), mainMerchantId: String(r.mainMerchantId || "").trim(), partialMerchantId: String(r.partialMerchantId || "").trim(), partialAmountUsd: Number(r.partialAmountUsd) }])).values()];
    if (rows.some(r => Boolean(r.productParentId) !== Boolean(r.sourceIds.length))) throw new Error("Choose Product Parent and at least one Source, or clear both to unmap.");
    if (rows.some(r => !r.productParentId && r.mainMerchantId)) throw new Error("Choose a Product Parent and Source before assigning a Main Merchant.");
    if (rows.some(r => !Number.isFinite(r.partialAmountUsd) || r.partialAmountUsd < 0 || Math.abs(r.partialAmountUsd * 100 - Math.round(r.partialAmountUsd * 100)) > 0.000001 || Boolean(r.partialMerchantId) !== (r.partialAmountUsd > 0) || (!r.productParentId && r.partialMerchantId))) throw new Error("Choose a partial merchant and a valid USD amount, or leave both empty.");
    const parentIds = cleanIds(rows.map(r => r.productParentId));
    const sourceIds = cleanIds(rows.flatMap(r => r.sourceIds));
    const merchantIds = cleanIds(rows.flatMap(r => [r.mainMerchantId, r.partialMerchantId]));
    const groups = await prisma.$transaction(async tx => {
      const [parents, sources, merchants, items] = await Promise.all([
        tx.productParent.findMany({ where: { id: { in: parentIds } }, select: { id: true } }),
        tx.orderSource.count({ where: { id: { in: sourceIds } } }),
        tx.merchant.count({ where: { id: { in: merchantIds } } }),
        tx.adsCostItem.findMany({ where: { id: { in: rows.map(r=>r.id) } }, include: { sources: true } }),
      ]);
      if (parents.length !== parentIds.length || sources !== sourceIds.length || merchants !== merchantIds.length || items.length !== rows.length) throw new Error("A selected campaign, product, merchant or Source no longer exists.");
      const groups = new Set<string>();
      const byId = new Map(items.map(item=>[item.id,item]));
      for (const row of rows) {
        const existing = byId.get(row.id)!;
        const owner = row.mainMerchantId || null;
        if (row.partialMerchantId && (row.partialMerchantId === owner || row.partialAmountUsd > Number(existing.amountSpent))) throw new Error("Partial merchant must differ from the Main Merchant and its amount must not exceed campaign spend.");
        const detach = csvMappingSignature(existing.productParentId, csvSourceIds(existing), existing.mainMerchantId) !== csvMappingSignature(row.productParentId, row.sourceIds, owner);
        if (detach && existing.reportGroupId) groups.add(existing.reportGroupId);
        await tx.adsCostItem.update({ where: { id: row.id }, data: {
          productParentId: row.productParentId || null,
          sourceId: row.sourceIds[0] || null,
          mainMerchantId: owner,
          partialMerchantId: row.partialMerchantId || null,
          partialAmountUsd: row.partialAmountUsd,
          ...(detach ? { reportGroupId: null } : {}),
        } });
        await tx.adsCostItemSource.deleteMany({ where: { itemId: row.id } });
        if (row.sourceIds.length) await tx.adsCostItemSource.createMany({ data: row.sourceIds.map(sourceId=>({ itemId: row.id, sourceId })) });
      }
      return [...groups];
    }, { timeout: 30000, isolationLevel: "Serializable" });
    for (const group of groups) await cleanupAdsReportGroup(group);
    refreshCosts();
    return { success: true, message: rows.length + " campaign mapping(s) saved. Total spend is unchanged." };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "Failed to save mappings." };
  }
}

export async function connectCsvCampaign(input: { itemId: string; targetId: string; targetType: "CSV" | "META" }): Promise<ActionResult> {
  if (!(await isAdmin())) return { success: false, message: "Unauthorized action." };
  try {
    if (!input.itemId || !input.targetId || (input.targetType !== "CSV" && input.targetType !== "META") || (input.targetType === "CSV" && input.itemId === input.targetId)) throw new Error("Choose a different mapped campaign.");
    const former = await prisma.$transaction(async tx => {
      const current = await tx.adsCostItem.findUnique({ where: { id: input.itemId }, include: { sources: true } });
      if (!current) throw new Error("Uploaded campaign not found.");
      let target: { id: string; productParentId: string; sourceIds: string[]; merchantId: string | null; reportGroupId: string | null };
      if (input.targetType === "CSV") {
        const item = await tx.adsCostItem.findUnique({ where: { id: input.targetId }, include: { sources: true } });
        if (!item?.productParentId || !csvSourceIds(item).length) throw new Error("Target CSV campaign must be mapped.");
        target = { id: item.id, productParentId: item.productParentId, sourceIds: csvSourceIds(item), merchantId: item.mainMerchantId, reportGroupId: item.reportGroupId };
      } else {
        const m = await tx.metaCampaignMapping.findUnique({ where: { campaignId: input.targetId }, include: { sources: true, campaign: { include: { adAccount: { select: { currency: true } } } } } });
        if (!m || !m.sources.length) throw new Error("Target Meta campaign must be mapped.");
        if (m.campaign.adAccount.currency.toUpperCase() !== "USD") throw new Error("CSV campaigns can only connect with USD campaigns.");
        target = { id: m.id, productParentId: m.productParentId, sourceIds: m.sources.map(s=>s.sourceId).sort(), merchantId: m.merchantId, reportGroupId: m.reportGroupId };
      }
      const currentIds = csvSourceIds(current);
      if (current.productParentId || currentIds.length) {
        if (csvMappingSignature(current.productParentId,currentIds,current.mainMerchantId) !== csvMappingSignature(target.productParentId,target.sourceIds,target.merchantId)) throw new Error("Connected campaigns must have the same Product Parent, Main Merchant and Sources. Update the mapping first.");
      }
      if (target.merchantId && current.partialMerchantId === target.merchantId && Number(current.partialAmountUsd) > 0) throw new Error("Clear or change the partial merchant before connecting to this Main Merchant.");
      const groupId = target.reportGroupId || (await tx.metaCampaignReportGroup.create({ data: {}, select: { id: true } })).id;
      if (!target.reportGroupId) {
        if (input.targetType === "CSV") await tx.adsCostItem.update({ where: { id: target.id }, data: { reportGroupId: groupId } });
        else await tx.metaCampaignMapping.update({ where: { id: target.id }, data: { reportGroupId: groupId } });
      }
      await tx.adsCostItem.update({ where: { id: current.id }, data: { productParentId: target.productParentId, sourceId: target.sourceIds[0], mainMerchantId: target.merchantId, reportGroupId: groupId } });
      await tx.adsCostItemSource.deleteMany({ where: { itemId: current.id } });
      await tx.adsCostItemSource.createMany({ data: target.sourceIds.map(sourceId=>({ itemId: current.id, sourceId })) });
      return current.reportGroupId && current.reportGroupId !== groupId ? current.reportGroupId : null;
    }, { timeout: 15000, isolationLevel: "Serializable" });
    await cleanupAdsReportGroup(former);
    refreshCosts();
    return { success: true, message: "Campaign connected. Product, Main Merchant and Sources match; each historical spend row stays intact." };
  } catch (error) { return { success: false, message: error instanceof Error ? error.message : "Connection failed." }; }
}

export async function disconnectCsvCampaign(itemId: string): Promise<ActionResult> {
  if (!(await isAdmin())) return { success: false, message: "Unauthorized action." };
  try {
    const item = await prisma.adsCostItem.findUnique({ where: { id: itemId }, select: { reportGroupId: true } });
    if (!item) throw new Error("Campaign not found.");
    await prisma.adsCostItem.update({ where: { id: itemId }, data: { reportGroupId: null } });
    await cleanupAdsReportGroup(item.reportGroupId);
    refreshCosts();
    return { success: true, message: "Campaign disconnected; mapping and spend retained." };
  } catch (error) { return { success: false, message: error instanceof Error ? error.message : "Disconnection failed." }; }
}

export async function deleteAdsCostUpload(uploadId: string): Promise<ActionResult> {
  if (!(await isAdmin())) return { success: false, message: "Unauthorized action." };
  try {
    const id = String(uploadId || "").trim();
    const items = await prisma.adsCostItem.findMany({ where: { uploadId: id }, select: { reportGroupId: true } });
    await prisma.adsCostUpload.delete({ where: { id } });
    for (const groupId of new Set(items.map(item => item.reportGroupId))) await cleanupAdsReportGroup(groupId);
    refreshCosts();
    return { success: true, message: "Upload deleted and reports recalculated." };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "Failed to delete upload." };
  }
}
