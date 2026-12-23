import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import Papa from "papaparse";

import { authOptions } from "@/lib/auth";
import { resolvePathaoSettlementFees } from "@/lib/pathao/settlement-fees";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CsvRow = Record<string, string>;

function normalizeKey(value: string) {
  return String(value || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizedRow(row: CsvRow) {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(row || {})) {
    out[normalizeKey(key)] = String(value ?? "").trim();
  }
  return out;
}

function pick(row: Record<string, string>, ...keys: string[]) {
  for (const key of keys) {
    const value = row[normalizeKey(key)];
    if (value !== undefined && value !== "") return value;
  }
  return "";
}

function money(value: string) {
  const normalized = String(value || "")
    .replace(/,/g, "")
    .replace(/[^0-9.-]/g, "")
    .trim();
  const number = Number(normalized || 0);
  return Number.isFinite(number) ? number : 0;
}

function parsePathaoDate(value: string) {
  const text = String(value || "").trim();
  if (!text) return null;

  const match = text.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (match) {
    const [, month, day, year, hour = "0", minute = "0", second = "0"] = match;
    return new Date(
      Date.UTC(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour) - 6,
        Number(minute),
        Number(second)
      )
    );
  }

  const isoLocal = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (isoLocal) {
    const [, year, month, day, hour = "0", minute = "0", second = "0"] = isoLocal;
    return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour) - 6, Number(minute), Number(second)));
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function POST(request: Request) {
  const { prisma } = await import("@/lib/prisma");
  const session = await getServerSession(authOptions);
  if (!session || !["ADMIN", "MANAGER"].includes(session.user.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  const courierId = String(formData.get("courierId") || "").trim();

  if (!courierId) {
    return NextResponse.json(
      { error: "Select the Pathao courier/account for this payment sheet." },
      { status: 400 }
    );
  }

  const courier = await prisma.courier.findFirst({
    where: {
      id: courierId,
      status: true,
      pathaoEnabled: true,
    },
    select: { id: true, name: true },
  });

  if (!courier) {
    return NextResponse.json(
      { error: "Selected Pathao courier/account is unavailable or API is disabled." },
      { status: 400 }
    );
  }

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose a Pathao payment CSV file." }, { status: 400 });
  }

  if (file.size > 12 * 1024 * 1024) {
    return NextResponse.json({ error: "Payment sheet is too large. Maximum 12 MB." }, { status: 400 });
  }

  const name = file.name || "pathao-payment.csv";
  if (!/\.(csv|txt)$/i.test(name)) {
    return NextResponse.json(
      { error: "Please upload the Pathao CSV export. Excel can open the same CSV normally." },
      { status: 400 }
    );
  }

  const text = await file.text();
  const parsed = Papa.parse<CsvRow>(text, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => String(header || "").replace(/^\uFEFF/, "").trim(),
  });

  if (parsed.errors.length && !parsed.data.length) {
    return NextResponse.json(
      { error: parsed.errors[0]?.message || "Unable to read Pathao payment sheet." },
      { status: 400 }
    );
  }

  const rows = parsed.data
    .map(normalizedRow)
    .map((row) => {
      const consignmentId = pick(
        row,
        "Order consignment id",
        "Consignment id",
        "Consignment"
      ).replace(/^["\']|["\']$/g, "");
      const merchantOrderId = pick(
        row,
        "Merchant order id",
        "Merchant order"
      ).replace(/^["']|["']$/g, "");

      const fees = resolvePathaoSettlementFees({ rawRow: row });
      return {
        row,
        consignmentId,
        merchantOrderId,
        orderCreatedAt: parsePathaoDate(pick(row, "Order created at", "Created date", "Created at")),
        paymentStatus: pick(row, "Payment Status", "Payment St"),
        collectibleAmount: money(pick(row, "Collectable Amount", "Collectable", "Collectible Amount")),
        collectedAmount: money(pick(row, "Collected amount")),
        totalFee: fees.totalFee,
        codFee: fees.codFee,
        deliveryFee: fees.deliveryFee,
        feeSource: fees.source,
        orderStatus: pick(row, "Order status"),
        storeName: pick(row, "Store name"),
        orderType: pick(row, "Invoice type", "Order type"),
        itemType: pick(row, "Item_type", "Item type"),
      };
    })
    .filter((row) => row.consignmentId);

  if (!rows.length) {
    return NextResponse.json(
      { error: 'No "Order consignment id" values were found in this file.' },
      { status: 400 }
    );
  }

  const consignmentIds = Array.from(new Set(rows.map((row) => row.consignmentId)));
  const existing = await prisma.pathaoSettlement.findMany({
    where: { consignmentId: { in: consignmentIds } },
    select: { consignmentId: true, orderId: true, upload: { select: { courierId: true } } },
  });
  const existingByConsignment = new Map(existing.map((row) => [row.consignmentId, row]));
  const existingIds = new Set(existingByConsignment.keys());

  const { getPathaoOrderInfo } = await import("@/lib/pathao/client");

  type ResolvedRow = (typeof rows)[number] & {
    apiMerchantOrderId: string;
    orderId: string | null;
    apiError: string | null;
    pathaoInfo: unknown;
    skipExisting?: boolean;
  };

  const resolvedRows: ResolvedRow[] = [];
  const batchSize = 8;

  for (let index = 0; index < rows.length; index += batchSize) {
    const batch = rows.slice(index, index + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (item): Promise<ResolvedRow> => {
        let info: any = null;
        let apiLookupError: string | null = null;
        let apiMerchantOrderId = "";
        const previous = existingByConsignment.get(item.consignmentId);
        const scope = { OR: [{ pathaoCourierId: courier.id }, { pathaoCourierId: null }] };

        const unresolved = (message: string, skipExisting = false): ResolvedRow => ({
          ...item, apiMerchantOrderId, orderId: null, apiError: message, pathaoInfo: info, skipExisting,
        });

        if (previous?.upload.courierId && previous.upload.courierId !== courier.id) {
          return unresolved("Consignment already belongs to another Pathao account; existing payment preserved.", true);
        }

        // Direct outbound/return consignment IDs are stronger than invoice text.
        // This also works for old parcels that no longer resolve through the API.
        const [outbound, returnTrack] = await Promise.all([
          prisma.order.findUnique({
            where: { pathaoConsignmentId: item.consignmentId },
            select: { id: true, pathaoCourierId: true, invoiceId: true, pathaoMerchantOrderId: true },
          }),
          prisma.pathaoReturnTrack.findUnique({
            where: { returnConsignmentId: item.consignmentId },
            select: { orderId: true, pathaoCourierId: true, merchantOrderId: true },
          }),
        ]);
        let orderId: string | null = null;
        let resolvedMerchantOrderId = item.merchantOrderId;
        let resolutionSource = "";
        if (outbound && returnTrack && outbound.id !== returnTrack.orderId) {
          return unresolved("Conflicting outbound and return consignment matches; review this row.", Boolean(previous));
        }
        if (outbound) {
          if (outbound.pathaoCourierId && outbound.pathaoCourierId !== courier.id) {
            return unresolved("Consignment is assigned to another Pathao account.", Boolean(previous));
          }
          orderId = outbound.id;
          resolvedMerchantOrderId = outbound.pathaoMerchantOrderId || outbound.invoiceId || item.merchantOrderId;
          resolutionSource = "OMS_CONSIGNMENT_ID";
        } else if (returnTrack) {
          if (returnTrack.pathaoCourierId !== courier.id) {
            return unresolved("Return consignment is assigned to another Pathao account.", Boolean(previous));
          }
          orderId = returnTrack.orderId;
          resolvedMerchantOrderId = returnTrack.merchantOrderId || item.merchantOrderId;
          resolutionSource = "OMS_RETURN_CONSIGNMENT_ID";
        }

        async function resolveInvoice(ids: string[]) {
          const keys = Array.from(new Set(ids.filter(Boolean)));
          if (!keys.length) return [];
          return prisma.order.findMany({
            where: { AND: [scope, { OR: [{ invoiceId: { in: keys } }, { pathaoMerchantOrderId: { in: keys } }] }] },
            select: { id: true, invoiceId: true, pathaoMerchantOrderId: true },
            take: 2,
          });
        }

        if (!orderId && item.merchantOrderId) {
          const matches = await resolveInvoice([item.merchantOrderId]);
          if (matches.length === 1) {
            orderId = matches[0].id;
            resolutionSource = "CSV_MERCHANT_ORDER_ID";
          } else if (matches.length > 1) {
            return unresolved("Multiple OMS orders match this invoice ID; review this row.", Boolean(previous));
          }
        }

        if (!orderId) {
          try {
            info = await getPathaoOrderInfo(courier.id, item.consignmentId);
            apiMerchantOrderId = String(info?.merchant_order_id || info?.invoice_id || "").trim().replace(/^["']|["']$/g, "");
          } catch (error) {
            apiLookupError = error instanceof Error ? error.message : "Pathao order lookup failed.";
          }
          const matches = await resolveInvoice([apiMerchantOrderId, item.merchantOrderId]);
          if (matches.length === 1) {
            orderId = matches[0].id;
            resolvedMerchantOrderId = apiMerchantOrderId || item.merchantOrderId;
            resolutionSource = "PATHAO_API";
          } else if (matches.length > 1) {
            return unresolved("Conflicting invoice matches; review this row.", Boolean(previous));
          }
        }

        // Never detach a previously matched settlement just because today's
        // API can no longer resolve it or the selected CSV contains a conflict.
        if (previous?.orderId && !orderId) {
          const saved = await prisma.order.findFirst({
            where: { id: previous.orderId, ...scope },
            select: { id: true, invoiceId: true, pathaoMerchantOrderId: true },
          });
          if (saved) {
            orderId = saved.id;
            resolvedMerchantOrderId = saved.pathaoMerchantOrderId || saved.invoiceId || item.merchantOrderId;
            resolutionSource = "EXISTING_SETTLEMENT";
          } else {
            return unresolved("Existing verified settlement could not be safely resolved; existing payment preserved.", true);
          }
        }
        if (previous?.orderId && orderId && previous.orderId !== orderId) {
          return unresolved("New match conflicts with existing verified OMS order; existing payment preserved.", true);
        }
        if (!orderId) return unresolved(apiLookupError || "No matching OMS consignment or merchant order ID found.");

        return {
          ...item,
          apiMerchantOrderId: resolvedMerchantOrderId,
          orderId,
          apiError: null,
          pathaoInfo: { ...(info || {}), resolutionSource, apiLookupError },
        };
      })
    );

    resolvedRows.push(...batchResults);
  }

  let matchedCount = 0;
  let unmatchedCount = 0;
  let duplicateCount = 0;
  let apiErrorCount = 0;

  const upload = await prisma.pathaoSettlementUpload.create({
    data: {
      fileName: name,
      courierId: courier.id,
      courierName: courier.name,
      rowCount: rows.length,
      matchedCount: 0,
      unmatchedCount: 0,
      duplicateCount: 0,
      uploadedByUserId: session.user.id || null,
    },
  });

  try {
    await prisma.$transaction(async (tx) => {
      for (const item of resolvedRows) {
        if (item.orderId) matchedCount += 1;
        else unmatchedCount += 1;
        if (item.apiError) apiErrorCount += 1;
        if (existingIds.has(item.consignmentId)) duplicateCount += 1;
        if (item.skipExisting) continue;

        const data = {
          orderId: item.orderId,
          merchantOrderId: item.apiMerchantOrderId || item.merchantOrderId || null,
          paymentStatus: item.paymentStatus || null,
          orderStatus: item.orderStatus || null,
          storeName: item.storeName || null,
          orderType: item.orderType || null,
          itemType: item.itemType || null,
          collectibleAmount: item.collectibleAmount,
          collectedAmount: item.collectedAmount,
          deliveryFee: item.deliveryFee,
          codFee: item.codFee,
          totalFee: item.totalFee,
          orderCreatedAt: item.orderCreatedAt,
          rawRow: {
            paymentSheet: item.row,
            pathaoOrderInfo: JSON.parse(JSON.stringify(item.pathaoInfo ?? null)) as Prisma.InputJsonValue | null,
            selectedCourierId: courier.id,
            selectedCourierName: courier.name,
            resolutionError: item.apiError,
          },
          uploadId: upload.id,
        };

        const settlement = await tx.pathaoSettlement.upsert({
          where: { consignmentId: item.consignmentId },
          create: {
            consignmentId: item.consignmentId,
            ...data,
          },
          update: data,
        });

        // Payment/accounting truth comes ONLY from the uploaded Pathao sheet.
        // Do not write per-row totals to Order here because one OMS order can
        // have both outbound and return consignment rows. We aggregate all
        // resolved settlement rows for that OMS order after the upserts finish.
        if (item.orderId) {
          await tx.orderAuditEvent.create({
            data: {
              orderId: item.orderId,
              eventType: "PATHAO_PAYMENT_SETTLED",
              title: "Pathao payment verified from CSV",
              details: {
                settlementId: settlement.id,
                uploadId: upload.id,
                fileName: name,
                courierId: courier.id,
                courierName: courier.name,
                sheetConsignmentId: item.consignmentId,
                merchantOrderId: item.apiMerchantOrderId || item.merchantOrderId || null,
                collectedAmount: item.collectedAmount,
                deliveryFee: item.deliveryFee,
                codFee: item.codFee,
                totalFee: item.totalFee,
              },
              performedByUserId: session.user.id || null,
              actorLabel: session.user.name || session.user.email || "OMS user",
            },
          });
        }
      }

      // Aggregate every resolved Pathao settlement row belonging to the same
      // OMS order. This is critical when outbound and return consignment IDs
      // differ. Re-uploaded consignment rows are upserted, so totals do not
      // duplicate.
      const matchedOrderIds = Array.from(
        new Set(
          resolvedRows
            .map((row) => row.orderId)
            .filter((id): id is string => Boolean(id))
        )
      );

      for (const orderId of matchedOrderIds) {
        const totals = await tx.pathaoSettlement.aggregate({
          where: { orderId },
          _sum: {
            collectedAmount: true,
            deliveryFee: true,
            codFee: true,
            totalFee: true,
          },
        });

        const latestRow = await tx.pathaoSettlement.findFirst({
          where: { orderId },
          orderBy: { updatedAt: "desc" },
          select: { consignmentId: true },
        });

        await tx.order.update({
          where: { id: orderId },
          data: {
            pathaoPaymentStatus: "PAYMENT_DONE",
            pathaoPaymentVerifiedAt: new Date(),
            pathaoSettlementCollectedAmount:
              totals._sum.collectedAmount || 0,
            pathaoSettlementDeliveryFee:
              totals._sum.deliveryFee || 0,
            pathaoSettlementCodFee:
              totals._sum.codFee || 0,
            pathaoSettlementTotalFee:
              totals._sum.totalFee || 0,
            pathaoSettlementConsignmentId:
              latestRow?.consignmentId || null,
            pathaoSettlementUploadId: upload.id,
          },
        });
      }

      await tx.pathaoSettlementUpload.update({
        where: { id: upload.id },
        data: {
          matchedCount,
          unmatchedCount,
          duplicateCount,
        },
      });
    }, {
      // A daily Pathao payment file can contain hundreds of parcels.
      // Prisma's default interactive transaction timeout is too short for
      // all settlement upserts + audit rows + OMS payment updates.
      maxWait: 15_000,
      timeout: 120_000,
    });
  } catch (error) {
    await prisma.pathaoSettlementUpload.delete({ where: { id: upload.id } }).catch(() => undefined);
    throw error;
  }

  revalidatePath("/dashboard/pathao-payment-settlement");
  revalidatePath("/dashboard/profit-margin");
  revalidatePath("/dashboard/pathao-return-track");
  revalidatePath("/dashboard/pathao-daily-report");

  return NextResponse.json({
    ok: true,
    uploadId: upload.id,
    fileName: name,
    rowCount: rows.length,
    matchedCount,
    unmatchedCount,
    duplicateCount,
    apiErrorCount,
    missingFeeCount: resolvedRows.filter((row) => Boolean(row.orderId) && row.feeSource === "MISSING").length,
    courier: {
      id: courier.id,
      name: courier.name,
    },
    totals: {
      collectedAmount: resolvedRows
        .filter((row) => Boolean(row.orderId))
        .reduce((sum, row) => sum + row.collectedAmount, 0),
      deliveryFee: resolvedRows
        .filter((row) => Boolean(row.orderId))
        .reduce((sum, row) => sum + row.deliveryFee, 0),
      codFee: resolvedRows
        .filter((row) => Boolean(row.orderId))
        .reduce((sum, row) => sum + row.codFee, 0),
      totalFee: resolvedRows
        .filter((row) => Boolean(row.orderId))
        .reduce((sum, row) => sum + row.totalFee, 0),
    },
  });
}
