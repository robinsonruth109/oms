"use server";

import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { syncMetaAdsRange } from "@/lib/meta-ads/sync";
import { cleanupAdsReportGroup } from "@/lib/ads-cost/report-groups";

type ActionResult = {
  success: boolean;
  message: string;
};

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "ADMIN") {
    throw new Error("Unauthorized action.");
  }
  return session;
}

function cleanIds(values: string[]) {
  return Array.from(
    new Set(
      (values || [])
        .map((value) => String(value || "").trim())
        .filter(Boolean)
    )
  );
}

function mappingSignature(
  productParentId: string,
  sourceIds: string[],
  merchantId?: string | null
) {
  return (
    String(productParentId || "").trim() +
    "::" +
    String(merchantId || "").trim() +
    "::" +
    cleanIds(sourceIds).sort().join(",")
  );
}

async function cleanupReportGroup(groupId: string | null | undefined) {
  await cleanupAdsReportGroup(groupId);
}

export async function saveMetaCampaignMapping(input: {
  campaignId: string;
  productParentId: string;
  merchantId?: string;
  sourceIds: string[];
}): Promise<ActionResult> {
  try {
    await requireAdmin();

    const campaignId = String(input.campaignId || "").trim();
    const productParentId = String(input.productParentId || "").trim();
    const merchantId = String(input.merchantId || "").trim() || null;
    const sourceIds = cleanIds(input.sourceIds);

    if (!campaignId || !productParentId || !sourceIds.length) {
      return {
        success: false,
        message: "Select one Product Parent and at least one Source.",
      };
    }

    const [campaign, parent, sourceCount] = await Promise.all([
      prisma.metaCampaign.findUnique({ where: { id: campaignId }, select: { id: true } }),
      prisma.productParent.findUnique({
        where: { id: productParentId },
        select: { id: true },
      }),
      prisma.orderSource.count({ where: { id: { in: sourceIds }, status: true } }),
    ]);

    if (!campaign || !parent || sourceCount !== sourceIds.length) {
      return { success: false, message: "Campaign, Product Parent, or Source is invalid." };
    }
    const existing = await prisma.metaCampaignMapping.findUnique({where:{campaignId},include:{sources:true}});
    const detach = Boolean(existing?.reportGroupId) && mappingSignature(existing!.productParentId, existing!.sources.map(s=>s.sourceId), existing!.merchantId) !== mappingSignature(productParentId,sourceIds,merchantId);
    await prisma.$transaction(async (tx) => {
      const mapping = await tx.metaCampaignMapping.upsert({
        where: { campaignId },
        create: { campaignId, productParentId, merchantId },
        update: { productParentId, merchantId, ...(detach?{reportGroupId:null}:{}) },
      });

      await tx.metaCampaignSource.deleteMany({
        where: { mappingId: mapping.id },
      });

      await tx.metaCampaignSource.createMany({
        data: sourceIds.map((sourceId) => ({
          mappingId: mapping.id,
          sourceId,
        })),
        skipDuplicates: true,
      });
    });

    if(detach) await cleanupReportGroup(existing?.reportGroupId);
    revalidatePath("/dashboard/ads-cost/sync");
    revalidatePath("/dashboard/ads-cost/report");
    revalidatePath("/dashboard/ads-cost/upload");
    return {
      success: true,
      message: "Campaign mapping saved. Meta spend remains one amount; sources are merged only for order calculations.",
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to save campaign mapping.",
    };
  }
}


export async function saveMetaCampaignMappings(input: {
  fromDate: string;
  toDate: string;
  mappings: {
    campaignId: string;
    productParentId: string;
    merchantId?: string;
    sourceIds: string[];
    partialMerchantId?: string;
    partialAmountUsd?: number;
  }[];
}): Promise<ActionResult> {
  try {
    await requireAdmin();

    const fromDate = String(input.fromDate || "").trim();
    const toDate = String(input.toDate || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      return { success: false, message: "Valid From and To dates are required for merchant allocation." };
    }

    const rows = (input.mappings || []).map((row) => ({
      campaignId: String(row.campaignId || "").trim(),
      productParentId: String(row.productParentId || "").trim(),
      merchantId: String(row.merchantId || "").trim() || null,
      sourceIds: cleanIds(row.sourceIds || []),
      partialMerchantId: String(row.partialMerchantId || "").trim() || null,
      partialAmountUsd: Math.max(0, Number(row.partialAmountUsd || 0)),
    }));

    if (!rows.length) {
      return { success: false, message: "No mapping changes to update." };
    }

    const duplicateCampaignIds = rows
      .map((row) => row.campaignId)
      .filter((id, index, all) => id && all.indexOf(id) !== index);

    if (duplicateCampaignIds.length) {
      return { success: false, message: "Duplicate campaign mapping found in update batch." };
    }

    for (const row of rows) {
      if (!row.campaignId) {
        return { success: false, message: "Campaign ID is required." };
      }

      const removing = !row.productParentId && row.sourceIds.length === 0;
      if (!removing && (!row.productParentId || !row.sourceIds.length)) {
        return {
          success: false,
          message: "Every changed campaign must have one Product Parent and at least one Source, or be fully cleared to remove the mapping.",
        };
      }

      if (row.partialAmountUsd > 0 && !row.partialMerchantId) {
        return { success: false, message: "Choose a Partial Merchant before entering a partial dollar amount." };
      }
      if (row.partialMerchantId && row.partialAmountUsd <= 0) {
        return { success: false, message: "Enter a Partial Merchant dollar amount greater than 0." };
      }
      if (row.partialMerchantId && row.partialMerchantId === row.merchantId) {
        return { success: false, message: "Partial Merchant must be different from the Main Merchant." };
      }
    }

    const campaignIds = rows.map((row) => row.campaignId);
    const parentIds = Array.from(new Set(rows.map((row) => row.productParentId).filter(Boolean)));
    const sourceIds = Array.from(new Set(rows.flatMap((row) => row.sourceIds)));
    const merchantIds = Array.from(
      new Set(
        rows.flatMap((row) => [row.merchantId, row.partialMerchantId]).filter((id): id is string => Boolean(id))
      )
    );

    const [campaignRows, parentRows, sourceCount, merchantCount] = await Promise.all([
      prisma.metaCampaign.findMany({
        where: { id: { in: campaignIds } },
        select: {
          id: true,
          dailySpends: {
            where: {
              spendDate: {
                gte: new Date(fromDate + "T00:00:00.000Z"),
                lte: new Date(toDate + "T23:59:59.999Z"),
              },
            },
            select: { amountSpent: true },
          },
        },
      }),
      parentIds.length
        ? prisma.productParent.findMany({
            where: { id: { in: parentIds }, status: true },
            select: { id: true },
          })
        : Promise.resolve([]),
      sourceIds.length
        ? prisma.orderSource.count({ where: { id: { in: sourceIds }, status: true } })
        : Promise.resolve(0),
      merchantIds.length
        ? prisma.merchant.count({ where: { id: { in: merchantIds }, status: true } })
        : Promise.resolve(0),
    ]);

    if (campaignRows.length !== campaignIds.length) {
      return { success: false, message: "One or more campaigns are invalid." };
    }
    if (parentRows.length !== parentIds.length) {
      return { success: false, message: "One or more Product Parents are invalid or inactive." };
    }
    if (sourceCount !== sourceIds.length) {
      return { success: false, message: "One or more Sources are invalid or inactive." };
    }
    if (merchantCount !== merchantIds.length) {
      return { success: false, message: "One or more Merchants are invalid or inactive." };
    }

    const campaignSpend = new Map(
      campaignRows.map((campaign) => [
        campaign.id,
        campaign.dailySpends.reduce((sum, spend) => sum + Number(spend.amountSpent), 0),
      ])
    );

    for (const row of rows) {
      const spend = campaignSpend.get(row.campaignId) || 0;
      if (row.partialAmountUsd > spend + 0.005) {
        return {
          success: false,
          message: `Partial Merchant amount cannot exceed campaign spend. Campaign spend is ${spend.toFixed(2)}.`,
        };
      }
    }

    let saved = 0;
    let removed = 0;

    const existingMappings = await prisma.metaCampaignMapping.findMany({
      where: { campaignId: { in: campaignIds } },
      include: { sources: true },
    });
    const existingByCampaign = new Map(
      existingMappings.map((mapping) => [mapping.campaignId, mapping])
    );
    const groupsToCleanup = new Set<string>();

    await prisma.$transaction(async (tx) => {
      for (const row of rows) {
        const removing = !row.productParentId && row.sourceIds.length === 0;

        if (removing) {
          const existing = existingByCampaign.get(row.campaignId);
          if (existing?.reportGroupId) groupsToCleanup.add(existing.reportGroupId);

          const result = await tx.metaCampaignMapping.deleteMany({
            where: { campaignId: row.campaignId },
          });
          removed += result.count;
          continue;
        }

        const existing = existingByCampaign.get(row.campaignId);
        const oldSignature = existing
          ? mappingSignature(
              existing.productParentId,
              existing.sources.map((item) => item.sourceId),
              existing.merchantId
            )
          : "";
        const nextSignature = mappingSignature(
          row.productParentId,
          row.sourceIds,
          row.merchantId
        );
        const shouldDisconnectGroup =
          Boolean(existing?.reportGroupId) && oldSignature !== nextSignature;

        if (shouldDisconnectGroup && existing?.reportGroupId) {
          groupsToCleanup.add(existing.reportGroupId);
        }

        const mapping = await tx.metaCampaignMapping.upsert({
          where: { campaignId: row.campaignId },
          create: {
            campaignId: row.campaignId,
            productParentId: row.productParentId,
            merchantId: row.merchantId,
          },
          update: {
            productParentId: row.productParentId,
            merchantId: row.merchantId,
            ...(shouldDisconnectGroup ? { reportGroupId: null } : {}),
          },
        });

        await tx.metaCampaignSource.deleteMany({ where: { mappingId: mapping.id } });
        await tx.metaCampaignSource.createMany({
          data: row.sourceIds.map((sourceId) => ({ mappingId: mapping.id, sourceId })),
          skipDuplicates: true,
        });

        await tx.metaCampaignMerchantAllocation.deleteMany({
          where: { mappingId: mapping.id, fromDate, toDate },
        });

        if (row.partialMerchantId && row.partialAmountUsd > 0) {
          await tx.metaCampaignMerchantAllocation.create({
            data: {
              mappingId: mapping.id,
              merchantId: row.partialMerchantId,
              fromDate,
              toDate,
              amountUsd: row.partialAmountUsd,
            },
          });
        }

        saved += 1;
      }
    });

    for (const groupId of groupsToCleanup) {
      await cleanupReportGroup(groupId);
    }

    revalidatePath("/dashboard/ads-cost/sync");
    revalidatePath("/dashboard/ads-cost/report");
    revalidatePath("/dashboard/ads-cost/upload");
    revalidatePath("/dashboard/profit-margin");

    return {
      success: true,
      message: `Updated ${saved} campaign mapping(s)${removed ? ` and removed ${removed}` : ""}. Partial Merchant allocations were saved for ${fromDate} to ${toDate}.`,
    };
  } catch (error) {
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to update campaign mappings.",
    };
  }
}

export async function connectMetaCampaignToExisting(input: {
  campaignId: string;
  targetCampaignId: string;
}): Promise<ActionResult> {
  try {
    await requireAdmin();

    const campaignId = String(input.campaignId || "").trim();
    const targetCampaignId = String(input.targetCampaignId || "").trim();

    if (!campaignId || !targetCampaignId || campaignId === targetCampaignId) {
      return {
        success: false,
        message: "Choose a different existing campaign to connect.",
      };
    }

    const mappings = await prisma.metaCampaignMapping.findMany({
      where: {
        campaignId: { in: [campaignId, targetCampaignId] },
      },
      include: {
        sources: true,
        campaign: {
          include: {
            adAccount: {
              select: { currency: true },
            },
          },
        },
      },
    });

    const current = mappings.find((row) => row.campaignId === campaignId);
    const target = mappings.find((row) => row.campaignId === targetCampaignId);

    if (!current || !target) {
      return {
        success: false,
        message: "Both campaigns must be mapped before they can be connected.",
      };
    }

    const currentSignature = mappingSignature(
      current.productParentId,
      current.sources.map((item) => item.sourceId),
      current.merchantId
    );
    const targetSignature = mappingSignature(
      target.productParentId,
      target.sources.map((item) => item.sourceId),
      target.merchantId
    );

    if (currentSignature !== targetSignature) {
      return {
        success: false,
        message:
          "Connected campaigns must use the same Product Parent and exactly the same Sources.",
      };
    }

    const currentCurrency = String(current.campaign.adAccount.currency || "").toUpperCase();
    const targetCurrency = String(target.campaign.adAccount.currency || "").toUpperCase();

    if (currentCurrency !== targetCurrency) {
      return {
        success: false,
        message: "Connected campaigns must use the same ad-account currency.",
      };
    }

    if (
      current.reportGroupId &&
      target.reportGroupId &&
      current.reportGroupId === target.reportGroupId
    ) {
      return {
        success: true,
        message: "These campaigns are already connected.",
      };
    }

    const previousGroupId = current.reportGroupId;

    let targetGroupId = target.reportGroupId;
    if (!targetGroupId) {
      const created = await prisma.metaCampaignReportGroup.create({
        data: {},
        select: { id: true },
      });
      targetGroupId = created.id;

      await prisma.metaCampaignMapping.update({
        where: { id: target.id },
        data: { reportGroupId: targetGroupId },
      });
    }

    await prisma.metaCampaignMapping.update({
      where: { id: current.id },
      data: { reportGroupId: targetGroupId },
    });

    if (previousGroupId && previousGroupId !== targetGroupId) {
      await cleanupReportGroup(previousGroupId);
    }

    revalidatePath("/dashboard/ads-cost/sync");
    revalidatePath("/dashboard/ads-cost/report");
    revalidatePath("/dashboard/ads-cost/upload");

    return {
      success: true,
      message: "Campaign connected. The Ads Cost Report will count OMS orders once for this group.",
    };
  } catch (error) {
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to connect campaign.",
    };
  }
}

export async function disconnectMetaCampaignReportGroup(
  campaignId: string
): Promise<ActionResult> {
  try {
    await requireAdmin();

    const id = String(campaignId || "").trim();
    if (!id) {
      return { success: false, message: "Campaign ID is required." };
    }

    const mapping = await prisma.metaCampaignMapping.findUnique({
      where: { campaignId: id },
      select: {
        id: true,
        reportGroupId: true,
      },
    });

    if (!mapping?.reportGroupId) {
      return {
        success: true,
        message: "Campaign is not connected to another campaign.",
      };
    }

    const groupId = mapping.reportGroupId;

    await prisma.metaCampaignMapping.update({
      where: { id: mapping.id },
      data: { reportGroupId: null },
    });

    await cleanupReportGroup(groupId);

    revalidatePath("/dashboard/ads-cost/sync");
    revalidatePath("/dashboard/ads-cost/report");
    revalidatePath("/dashboard/ads-cost/upload");

    return {
      success: true,
      message: "Campaign disconnected from the reporting group.",
    };
  } catch (error) {
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to disconnect campaign.",
    };
  }
}

export async function removeMetaCampaignMapping(
  campaignId: string
): Promise<ActionResult> {
  try {
    await requireAdmin();

    const id = String(campaignId || "").trim();
    if (!id) return { success: false, message: "Campaign ID is required." };

    const mapping = await prisma.metaCampaignMapping.findUnique({where:{campaignId:id},select:{reportGroupId:true}});
    await prisma.metaCampaignMapping.deleteMany({
      where: { campaignId: id },
    });
    await cleanupReportGroup(mapping?.reportGroupId);

    revalidatePath("/dashboard/ads-cost/sync");
    revalidatePath("/dashboard/ads-cost/report");
    revalidatePath("/dashboard/ads-cost/upload");
    return { success: true, message: "Campaign mapping removed." };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to remove mapping.",
    };
  }
}

export async function toggleMetaAdAccount(
  accountId: string,
  enabled: boolean
): Promise<ActionResult> {
  try {
    await requireAdmin();

    await prisma.metaAdAccount.update({
      where: { id: String(accountId || "").trim() },
      data: { enabled: Boolean(enabled) },
    });

    revalidatePath("/dashboard/ads-cost/sync");
    revalidatePath("/dashboard/ads-cost/report");
    revalidatePath("/dashboard/ads-cost/upload");
    return {
      success: true,
      message: enabled ? "Ad account enabled." : "Ad account disabled.",
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to update ad account.",
    };
  }
}

export async function syncMetaAdsNow(input: {
  accountId?: string;
  fromDate: string;
  toDate: string;
}): Promise<ActionResult> {
  try {
    await requireAdmin();

    const result = await syncMetaAdsRange({
      accountId: String(input.accountId || "").trim() || undefined,
      fromDate: String(input.fromDate || "").trim(),
      toDate: String(input.toDate || "").trim(),
      mode: "MANUAL",
    });

    revalidatePath("/dashboard/ads-cost/sync");

    return {
      success: result.failureCount === 0 && result.successCount > 0,
      message: result.message + " " + result.results.reduce((sum, row) => sum + row.rowsSynced, 0) + " daily rows synced. " +
        (result.results.some(row => row.success && row.rowsSynced === 0) ? "One or more accounts returned no valid rows; their stored spend is retained. " : "") +
        (result.failureCount ? result.results.filter(row => !row.success).slice(0,3).map(row => row.accountName + ": " + row.message).join(" | ") : ""),
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Meta Ads sync failed.",
    };
  }
}

export async function disconnectMetaConnection(
  connectionId: string
): Promise<ActionResult> {
  try {
    await requireAdmin();

    const id = String(connectionId || "").trim();

    await prisma.$transaction([
      prisma.metaAdsConnection.update({
        where: { id },
        data: {
          status: false,
          lastSyncStatus: "DISCONNECTED",
          lastSyncMessage: "Disconnected from OMS.",
        },
      }),
      prisma.metaAdAccount.updateMany({
        where: { connectionId: id },
        data: { enabled: false },
      }),
    ]);

    revalidatePath("/dashboard/ads-cost/sync");
    revalidatePath("/dashboard/ads-cost/report");
    revalidatePath("/dashboard/ads-cost/upload");
    return {
      success: true,
      message: "Meta connection disconnected. Historical spend and mappings were kept.",
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Failed to disconnect Meta.",
    };
  }
}
