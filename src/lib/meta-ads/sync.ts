import { decryptSecret } from "@/lib/shop-settings-crypto";
import { getCampaignInsights } from "./client";
import { parseMetaSyncDate as parseDate, META_SYNC_WINDOW_DAYS } from "./sync-range";

type SyncMode = "MANUAL" | "AUTO";

function validateRange(fromDate: string, toDate: string) {
  const from = parseDate(fromDate);
  const to = parseDate(toDate);
  const days = Math.floor((to.getTime() - from.getTime()) / 86400000) + 1;
  if (days < 1) throw new Error("From date cannot be after To date.");
  if (days > META_SYNC_WINDOW_DAYS) throw new Error("Meta Ads sync is limited to 31 days per request.");
}

function metaPurchaseCount(
  actions: { action_type?: string; value?: string }[] | undefined
) {
  const rows = actions || [];
  const priority = [
    "omni_purchase",
    "purchase",
    "offsite_conversion.fb_pixel_purchase",
  ];

  for (const actionType of priority) {
    const match = rows.find((row) => row.action_type === actionType);
    if (match) {
      const value = Number(match.value || 0);
      return Number.isFinite(value) ? value : 0;
    }
  }

  return 0;
}

function tokenFromConnection(connection: {
  accessTokenEncrypted: string;
  accessTokenIv: string;
  accessTokenTag: string;
  tokenExpiresAt: Date | null;
}) {
  // The stored expiration is advisory; Meta is authoritative about token validity.
  // Reauthorization may have refreshed the token while an older sync was queued.
  return decryptSecret({
    encrypted: connection.accessTokenEncrypted,
    iv: connection.accessTokenIv,
    tag: connection.accessTokenTag,
  });
}

async function syncOneAccount(input: {
  account: any;
  fromDate: string;
  toDate: string;
  mode: SyncMode;
}) {
  const { prisma } = await import("@/lib/prisma");
  const run = await prisma.metaAdsSyncRun.create({
    data: {
      adAccountId: input.account.id,
      mode: input.mode,
      fromDate: input.fromDate,
      toDate: input.toDate,
      status: "RUNNING",
    },
  });

  try {
    const current = await prisma.metaAdAccount.findUnique({where:{id:input.account.id},include:{connection:true}});
    if (!current?.enabled || !current.connection.status) throw new Error("Account disabled or disconnected.");
    const rows = await getCampaignInsights({
      accessToken: tokenFromConnection(current.connection),
      metaAccountId: input.account.metaAccountId,
      fromDate: input.fromDate,
      toDate: input.toDate,
    });

    const validRows = rows.filter((row) => {
      if (!row.campaign_id || !row.date_start || row.spend == null ||
          String(row.spend).trim() === "" || !Number.isFinite(Number(row.spend)) ||
          Number(row.spend) < 0) return false;
      const day = String(row.date_start);
      try {
        parseDate(day);
        return day >= input.fromDate && day <= input.toDate;
      } catch {
        return false;
      }
    });
    const uniqueCampaigns = new Set(validRows.map((row) => String(row.campaign_id)));

    // The OMS database is a historical spend archive, not a mirror of the
    // currently available Meta campaigns. Deleted/archived campaigns,
    // missing insights and empty responses must NEVER remove saved costs.
    // Only upsert explicitly returned, valid daily rows by their unique key.
    // A failed request or partial write can be retried without duplicates or
    // clearing any previously synced records.

    const campaignIdMap = new Map<string, { id: string; campaignName: string }>();

    for (const row of validRows) {
      const metaCampaignId = String(row.campaign_id);
      const returnedName = String(row.campaign_name || "").trim();
      const campaignName = returnedName || "Campaign " + metaCampaignId;

      if (!campaignIdMap.has(metaCampaignId)) {
        const campaign = await prisma.metaCampaign.upsert({
          where: {
            adAccountId_metaCampaignId: {
              adAccountId: input.account.id,
              metaCampaignId,
            },
          },
          create: {
            adAccountId: input.account.id,
            metaCampaignId,
            campaignName,
            lastSeenAt: new Date(),
          },
          update: {
            ...(returnedName ? { campaignName: returnedName } : {}),
            lastSeenAt: new Date(),
          },
          select: {
            id: true,
            campaignName: true,
          },
        });

        campaignIdMap.set(metaCampaignId, campaign);
      }

      const savedCampaign = campaignIdMap.get(metaCampaignId)!;
      const campaignId = savedCampaign.id;
      const nameSnapshot = returnedName || savedCampaign.campaignName;
      const spendDate = parseDate(String(row.date_start));

      await prisma.metaDailySpend.upsert({
        where: {
          adAccountId_campaignId_spendDate: {
            adAccountId: input.account.id,
            campaignId,
            spendDate,
          },
        },
        create: {
          adAccountId: input.account.id,
          campaignId,
          spendDate,
          amountSpent: Number(row.spend),
          metaPurchases: metaPurchaseCount(row.actions),
          currency: input.account.currency || "USD",
          campaignNameSnapshot: nameSnapshot,
          syncedAt: new Date(),
        },
        update: {
          amountSpent: Number(row.spend),
          metaPurchases: metaPurchaseCount(row.actions),
          currency: input.account.currency || "USD",
          campaignNameSnapshot: nameSnapshot,
          syncedAt: new Date(),
        },
      });
    }

    const message =
      validRows.length +
      " daily campaign spend row(s) synced from Meta for " +
      input.account.name +
      ". Previously stored spend missing from this response was retained." +
      (validRows.length === 0 ? " Meta returned no valid rows for this period." : "") +
      (rows.length > validRows.length ? " " + (rows.length - validRows.length) + " invalid row(s) skipped." : "");

    await prisma.$transaction([
      prisma.metaAdsSyncRun.update({
        where: { id: run.id },
        data: {
          status: "SUCCESS",
          campaignsSeen: uniqueCampaigns.size,
          rowsSynced: validRows.length,
          message,
          finishedAt: new Date(),
        },
      }),
      prisma.metaAdAccount.update({
        where: { id: input.account.id },
        data: {
          lastSyncAt: new Date(),
          lastSyncStatus: "SUCCESS",
          lastSyncMessage: message,
        },
      }),
    ]);

    return {
      accountId: input.account.id,
      accountName: input.account.name,
      success: true,
      campaignsSeen: uniqueCampaigns.size,
      rowsSynced: validRows.length,
      message,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Meta Ads sync failed.";
    await prisma.$transaction([
      prisma.metaAdsSyncRun.update({
        where: { id: run.id },
        data: { status: "FAILED", message, finishedAt: new Date() },
      }),
      prisma.metaAdAccount.update({
        where: { id: input.account.id },
        data: { lastSyncAt: new Date(), lastSyncStatus: "FAILED", lastSyncMessage: message },
      }),
    ]).catch(() => undefined);

    return {
      accountId: input.account.id,
      accountName: input.account.name,
      success: false,
      campaignsSeen: 0,
      rowsSynced: 0,
      message,
    };
  }
}

export async function syncMetaAdsRange(input: {
  fromDate: string;
  toDate: string;
  mode: SyncMode;
  accountId?: string;
}) {
  validateRange(input.fromDate, input.toDate);
  const { prisma } = await import("@/lib/prisma");
  const accounts = await prisma.metaAdAccount.findMany({
    where: {
      enabled: true,
      ...(input.accountId ? { id: input.accountId } : {}),
      connection: { status: true },
    },
    include: { connection: true },
    orderBy: { name: "asc" },
  });

  if (!accounts.length) {
    return { results: [], successCount: 0, failureCount: 0, message: "No enabled Meta ad accounts are connected." };
  }

  const results = [];
  for (const account of accounts) {
    results.push(
      await syncOneAccount({
        account,
        fromDate: input.fromDate,
        toDate: input.toDate,
        mode: input.mode,
      })
    );
  }

  const successCount = results.filter((result) => result.success).length;
  const failureCount = results.length - successCount;
  const connectionIds = Array.from(new Set(accounts.map((account) => account.connectionId)));

  for (const connectionId of connectionIds) {
    const accountIds = new Set(
      accounts.filter((account) => account.connectionId === connectionId).map((account) => account.id)
    );
    const connectedResults = results.filter((result) => accountIds.has(result.accountId));
    const failed = connectedResults.filter((result) => !result.success);
    const message = failed.length
      ? failed.map((result) => result.accountName + ": " + result.message).join(" | ")
      : connectedResults.map((result) => result.accountName + ": " + result.rowsSynced + " row(s)").join(" | ");

    await prisma.metaAdsConnection.update({
      where: { id: connectionId },
      data: {
        lastSyncAt: new Date(),
        lastSyncStatus: failed.length ? "PARTIAL_OR_FAILED" : "SUCCESS",
        lastSyncMessage: message,
      },
    });
  }

  return {
    results,
    successCount,
    failureCount,
    message: successCount + " account(s) synced successfully; " + failureCount + " failed.",
  };
}
