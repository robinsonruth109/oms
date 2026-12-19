import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import type { ReactElement, ReactNode } from "react";
import {
  AlertTriangle,
  CircleDollarSign,
  Banknote,
  Megaphone,
  ReceiptText,
  Truck,
  Users,
} from "lucide-react";

import { authOptions } from "@/lib/auth";
import { reconcileAdsSpend, csvSourceIds } from "@/lib/ads-cost/accounting";
import {
  bangladeshDateEndUtc,
  bangladeshDateStartUtc,
  getBangladeshDateInputValue,
} from "@/lib/bangladesh-time";
import { calculateSalaryTotals, getSalaryAttendance } from "@/lib/finance/salary";
import ProductPerformanceReport, {
  type ParentProductPerformanceRow,
  type ProductPerformanceChildRow,
} from "./product-performance-report";

type Props = {
  searchParams?: Promise<{
    from?: string;
    to?: string;
    sourceId?: string;
    courierId?: string;
    merchantId?: string;
    assumption?: string;
  }>;
};

type CostCategory = { category: string; amount: number; entries: number };
type OperationRow = {
  id: string;
  name: string;
  delivered: number;
  returned: number;
  revenue: number;
  cogs: number;
  deliveryCost: number;
  returnCost: number;
};
type AdsRow = {
  key: string;
  campaign: string;
  account: string;
  periodAmount: number;
  appliedAmount: number;
};

function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function taka(value: number) {
  return "Tk " + Number(value || 0).toLocaleString("en-BD", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function numberValue(value: unknown) {
  const result = Number(value || 0);
  return Number.isFinite(result) ? result : 0;
}

function rawNumber(payload: unknown, keys: string[]) {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));

  function find(value: unknown, depth = 0): unknown {
    if (depth > 8 || value === null || value === undefined) return undefined;

    if (Array.isArray(value)) {
      for (const child of value) {
        const found = find(child, depth + 1);
        if (found !== undefined) return found;
      }
      return undefined;
    }

    if (typeof value !== "object") return undefined;

    const record = value as Record<string, unknown>;
    for (const [key, child] of Object.entries(record)) {
      if (wanted.has(key.toLowerCase())) return child;
    }

    for (const child of Object.values(record)) {
      const found = find(child, depth + 1);
      if (found !== undefined) return found;
    }

    return undefined;
  }

  const value = find(payload);
  if (value === undefined || value === null) return null;

  const parsed = Number(
    typeof value === "string" ? value.replace(/[^\d.-]/g, "") : value
  );
  return Number.isFinite(parsed) ? parsed : null;
}

function eventName(value: string) {
  return String(value || "").trim().toLowerCase().replace(/_/g, "-");
}

function displayEvent(value: string) {
  return value
    .replace(/^order\./, "")
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function monthKeys(from: string, to: string) {
  const fromMatch = /^(\d{4})-(\d{2})-\d{2}$/.exec(from);
  const toMatch = /^(\d{4})-(\d{2})-\d{2}$/.exec(to);
  if (!fromMatch || !toMatch) return [] as string[];

  let year = Number(fromMatch[1]);
  let month = Number(fromMatch[2]);
  const endYear = Number(toMatch[1]);
  const endMonth = Number(toMatch[2]);
  const rows: string[] = [];

  while (year < endYear || (year === endYear && month <= endMonth)) {
    rows.push(String(year) + "-" + String(month).padStart(2, "0"));
    month += 1;
    if (month === 13) {
      month = 1;
      year += 1;
    }
  }
  return rows;
}

function dateEpoch(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function monthShare(month: string, from: string, to: string) {
  const parts = month.split("-").map(Number);
  const year = parts[0];
  const monthNo = parts[1];
  const days = new Date(Date.UTC(year, monthNo, 0)).getUTCDate();
  const first = Date.UTC(year, monthNo - 1, 1);
  const last = Date.UTC(year, monthNo - 1, days);
  const start = Math.max(first, dateEpoch(from));
  const end = Math.min(last, dateEpoch(to));
  const used = end >= start ? Math.floor((end - start) / 86400000) + 1 : 0;
  return { used, days, share: used / days };
}

function costIncluded(category: string) {
  const key = String(category || "").trim().toLowerCase();
  return ![
    "salary",
    "salary advance",
    "employee loan",
    "employee payable settlement",
    "product purchase",
    "product purchases",
    "product purches",
  ].includes(key);
}

export type ProfitSnapshot = {
  from: string; to: string; shipped: number; verified: number; verifiedDelivered: number; verifiedReturned: number; partial: number;
  revenue: number; cogs: number; deliveryCost: number; returnCost: number; ads: number; salary: number; daily: number; office: number; net: number; missingCosts: number; unsupportedCurrencies: string[];
  sources: { name: string; shipped: number; delivered: number; returned: number; revenue: number; contribution: number }[];
};
export async function getProfitSnapshot(from: string, to: string): Promise<ProfitSnapshot> {
  return buildProfitMargin({ searchParams: Promise.resolve({ from, to }) }, true);
}
export default async function ProfitMarginPage(props: Props) {
  return buildProfitMargin(props, false);
}
async function buildProfitMargin(props: Props, snapshot: true): Promise<ProfitSnapshot>;
async function buildProfitMargin(props: Props, snapshot: false): Promise<ReactElement>;
async function buildProfitMargin({ searchParams }: Props, snapshot: boolean): Promise<ProfitSnapshot | ReactElement> {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "ADMIN") redirect("/dashboard");

  const params = (await searchParams) || {};
  const today = getBangladeshDateInputValue();
  let from = validDate(String(params.from || "")) ? String(params.from) : today;
  let to = validDate(String(params.to || "")) ? String(params.to) : today;
  if (from > to) [from, to] = [to, from];

  const sourceId = String(params.sourceId || "").trim();
  const courierId = String(params.courierId || "").trim();
  const merchantId = String(params.merchantId || "").trim();
  const assumptionMode = params.assumption === "1";
  const merchantFilterActive = Boolean(merchantId);
  const omsMerchantSelected = merchantId === "__OMS__";
  const start = bangladeshDateStartUtc(from);
  const end = bangladeshDateEndUtc(to);

  const fromMonth = from.slice(0, 7);
  const toMonth = to.slice(0, 7);
  const financeMonthStart = bangladeshDateStartUtc(fromMonth + "-01");
  const toParts = toMonth.split("-").map(Number);
  const toMonthDays = new Date(
    Date.UTC(toParts[0], toParts[1], 0)
  ).getUTCDate();
  const financeMonthEnd = bangladeshDateEndUtc(
    toMonth + "-" + String(toMonthDays).padStart(2, "0")
  );
  const { prisma } = await import("@/lib/prisma");

  const [sources, couriers, merchants, webhooks, financeRows, dollarRates, metaRowsRaw, csvUploads, salaryProfiles, shopSetting] =
    await Promise.all([
      prisma.orderSource.findMany({
        where: { status: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, type: true },
      }),
      prisma.courier.findMany({
        where: { status: true, pathaoEnabled: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      prisma.merchant.findMany({
        where: { status: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      prisma.pathaoWebhookEvent.findMany({
        where: {
          signatureValid: true,
          processed: true,
          orderId: { not: null },
          order: {
            is: {
              readyToShipAt: { gte: start, lte: end },
              pathaoConsignmentId: { not: null },
            },
          },
        },
        orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          orderId: true,
          eventName: true,
          receivedAt: true,
          rawPayload: true,
        },
      }),
      prisma.financeDailyCost.findMany({
        where: { costDate: { gte: financeMonthStart, lte: financeMonthEnd } },
        orderBy: [{ costDate: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          bookType: true,
          entryType: true,
          category: true,
          amount: true,
          costDate: true,
        },
      }),
      prisma.dailyDollarRate.findMany({
        where: { rateDate: { gte: start, lte: end } },
        orderBy: { rateDate: "asc" },
        select: { rateDate: true, usdAmount: true, bdtAmount: true },
      }),
      prisma.metaDailySpend.findMany({
        where: { spendDate: { gte: start, lte: end } },
        orderBy: [{ spendDate: "asc" }, { campaignNameSnapshot: "asc" }],
        select: {
          id: true,
          spendDate: true,
          amountSpent: true,
          currency: true,
          campaignNameSnapshot: true,
          adAccount: { select: { id: true, name: true } },
          campaign: {
            select: {
              id: true,
              mapping: {
                select: {
                  productParentId: true,
                  reportGroupId: true,
                  merchantId: true,
                  merchantAllocations: {
                    where: { fromDate: from, toDate: to },
                    select: { merchantId: true, amountUsd: true },
                  },
                  sources: { select: { sourceId: true } },
                },
              },
            },
          },
        },
      }),
      prisma.adsCostUpload.findMany({
        where: { uploadDate: { gte: start, lte: end } },
        orderBy: [{ uploadDate: "asc" }, { createdAt: "desc" }],
        include: { items: { include: { productParent: { select: { merchantId: true } }, sources: { select: { sourceId: true } } } } },
      }),
      prisma.salaryProfile.findMany({
        include: {
          user: { select: { id: true, name: true, username: true } },
          salaryMonths: { include: { transactions: true } },
        },
        orderBy: { user: { name: "asc" } },
      }),
      prisma.shopSetting.findUnique({
        where: { id: "default" },
        select: { defaultDollarRate: true },
      }),
    ]);

  const defaultDollarRate = numberValue(shopSetting?.defaultDollarRate) || 127.5;
  const reconciledAds = reconcileAdsSpend(metaRowsRaw, csvUploads);
  // Normalize CSV campaign rows to the same attribution shape as Meta. Every
  // saved amount flows into unfiltered P&L, even before product/source mapping.
  const adsRowsRaw = [
    ...reconciledAds.meta,
    ...reconciledAds.csv.flatMap(upload => upload.items.map(item => ({
      id: "CSV:" + item.id,
      spendDate: upload.uploadDate,
      amountSpent: item.amountSpent,
      currency: "USD",
      campaignNameSnapshot: item.campaignName,
      adAccount: { id: "CSV:" + (upload.scopeKey || "LEGACY"), name: "CSV Upload · " + (upload.fileName || getBangladeshDateInputValue(upload.uploadDate)) },
      campaign: {
        id: "CSV:" + item.id,
        mapping: item.productParentId && csvSourceIds(item).length ? {
          productParentId: item.productParentId,
          reportGroupId: item.reportGroupId,
          merchantId: item.productParent?.merchantId || null,
          merchantAllocations: item.partialMerchantId && Number(item.partialAmountUsd)>0 ? [{ merchantId:item.partialMerchantId, amountUsd:item.partialAmountUsd }] : [],
          sources: csvSourceIds(item).map(sourceId=>({sourceId})),
        } : null,
      },
    }))),
  ];

  // Profit Margin cohort is shipment-date based. Do not require a webhook:
  // a Pathao settlement sheet can verify a parcel even if callback history is incomplete.
  const orders = await prisma.order.findMany({
        where: {
          readyToShipAt: { gte: start, lte: end },
          pathaoConsignmentId: { not: null },
        },
        select: {
          id: true,
          invoiceId: true,
          sourceId: true,
          pathaoCourierId: true,
          pathaoConsignmentId: true,
          orderStatus: true,
          pathaoReturnTracks: { take: 1, select: { id: true } },
          totalAmount: true,
          advance: true,
          deliveryCharge: true,
          pathaoDeliveryFee: true,
          pathaoAmountToCollect: true,
          pathaoAuthorizedCodAmount: true,
          pathaoOrderStatus: true,
          pathaoOrderStatusSlug: true,
          pathaoPaymentStatus: true,
          pathaoPaymentVerifiedAt: true,
          pathaoSettlementCollectedAmount: true,
          pathaoSettlementDeliveryFee: true,
          pathaoSettlementCodFee: true,
          pathaoSettlementTotalFee: true,
          source: { select: { id: true, name: true, type: true } },
          pathaoCourier: { select: { id: true, name: true } },
          items: {
            select: {
              id: true,
              quantity: true,
              lineTotal: true,
              productSku: true,
              productName: true,
              product: {
                select: {
                  id: true,
                  inventoryKind: true,
                  purchasePrice: true,
                  unitsPerSale: true,
                  parent: {
                    select: {
                      id: true,
                      sku: true,
                      name: true,
                      stockMode: true,
                      merchantId: true,
                      purchasePrice: true,
                    },
                  },
                  bundleComponents: {
                    select: {
                      units: true,
                      componentProduct: { select: { purchasePrice: true } },
                    },
                  },
                },
              },
            },
          },
        },
      });

  const eventMap = new Map<string, typeof webhooks>();
  for (const webhook of webhooks) {
    if (!webhook.orderId) continue;
    const list = eventMap.get(webhook.orderId) || [];
    list.push(webhook);
    eventMap.set(webhook.orderId, list);
  }

  type Evaluated = {
    order: (typeof orders)[number];
    delivered: boolean;
    returned: boolean;
    partial: boolean;
    latest: string;
    revenue: number;
    codRevenue: number;
    advanceRevenue: number;
    billed: number;
    deliveryIncome: number;
    cogs: number;
    deliveryBaseCost: number;
    codFeeCost: number;
    deliveryCost: number;
    returnCost: number;
    returnCollectedAmount: number;
    missingCost: number;
    missingReturnFee: boolean;
    settlementVerified: boolean;
    feeSource: "SETTLEMENT" | "UNRESOLVED";
    assumed: boolean;
  };

  function cogsForItem(item: (typeof orders)[number]["items"][number]) {
    const product = item.product;
    const qty = Math.max(0, Number(item.quantity || 0));
    if (!product) return { amount: 0, missing: true };

    if (product.inventoryKind === "BUNDLE") {
      const setCost = product.bundleComponents.reduce(
        (sum, part) => sum + numberValue(part.componentProduct.purchasePrice) * part.units,
        0
      );
      return { amount: setCost * qty, missing: setCost <= 0 };
    }

    if (product.parent.stockMode === "PARENT_STOCK") {
      const price = numberValue(product.parent.purchasePrice);
      return {
        amount: price * Math.max(1, Number(product.unitsPerSale || 1)) * qty,
        missing: price <= 0,
      };
    }

    const price = numberValue(product.purchasePrice);
    return { amount: price * qty, missing: price <= 0 };
  }

  function itemMatchesMerchant(
    item: (typeof orders)[number]["items"][number]
  ) {
    if (!merchantFilterActive) return true;
    const ownerId = item.product?.parent.merchantId || null;
    return omsMerchantSelected ? ownerId === null : ownerId === merchantId;
  }

  function merchantSlice(row: Evaluated): Evaluated | null {
    if (!merchantFilterActive) return row;

    const ownedItems = row.order.items.filter(itemMatchesMerchant);
    if (!ownedItems.length) return null;

    const fullLineValue = row.order.items.reduce(
      (sum, item) => sum + numberValue(item.lineTotal),
      0
    );
    const ownedLineValue = ownedItems.reduce(
      (sum, item) => sum + numberValue(item.lineTotal),
      0
    );
    const share =
      fullLineValue > 0
        ? ownedLineValue / fullLineValue
        : ownedItems.length / Math.max(1, row.order.items.length);

    let ownedCogs = 0;
    let ownedMissingCost = 0;
    if (row.delivered && (!assumptionMode || row.settlementVerified || row.assumed)) {
      for (const item of ownedItems) {
        const result = cogsForItem(item);
        ownedCogs += result.amount;
        if (result.missing) ownedMissingCost += 1;
      }
    }

    return {
      ...row,
      revenue: row.revenue * share,
      codRevenue: row.codRevenue * share,
      advanceRevenue: row.advanceRevenue * share,
      billed: row.billed * share,
      deliveryIncome: row.deliveryIncome * share,
      cogs: ownedCogs,
      deliveryBaseCost: row.deliveryBaseCost * share,
      codFeeCost: row.codFeeCost * share,
      deliveryCost: row.deliveryCost * share,
      returnCost: row.returnCost * share,
      returnCollectedAmount: row.returnCollectedAmount * share,
      missingCost: ownedMissingCost,
      missingReturnFee: row.missingReturnFee && share > 0,
    };
  }

  // Forecasting is report-only: never mutate lifecycle, settlement or inventory.
  // OMS deliveryCharge is a proxy for the future courier fee, not a verified fee.
  function canAssumeDelivery(order: (typeof orders)[number], latest: string, verified: boolean) {
    if (!assumptionMode || verified || order.pathaoReturnTracks.length) return false;
    if (["CANCELLED", "TRASH", "STOCK_OUT", "DOUBLE_ORDER", "RETURNED", "PARTIAL_RETURN"].includes(order.orderStatus)) return false;
    const status = [latest, order.pathaoOrderStatusSlug, order.pathaoOrderStatus]
      .join(" ").toLowerCase().replace(/[_-]+/g, " ");
    return !/return|cancel|partial|pickup failed|lost|damage|exchange|reject|trash/.test(status);
  }

  const evaluated: Evaluated[] = [];
  for (const order of orders) {
    const events = eventMap.get(order.id) || [];

    let deliveredAt = -1;
    let returnedAt = -1;
    let partialAt = -1;
    let latest = "unknown";
    let latestAt = -1;

    for (const webhook of events) {
      const name = eventName(webhook.eventName);
      const time = webhook.receivedAt.getTime();
      if (time >= latestAt) {
        latestAt = time;
        latest = name;
      }
      if (name === "order.delivered" || name === "delivered") {
        deliveredAt = time;
      }
      if (name === "order.partial-delivery" || name === "partial-delivery") {
        partialAt = time;
      }
      if (
        name === "order.returned" ||
        name === "order.return" ||
        name === "order.return-id-created" ||
        name === "order.return-in-transit" ||
        name === "order.returned-to-merchant" ||
        name === "order.paid-return" ||
        name === "returned" ||
        name === "return"
      ) {
        returnedAt = Math.max(returnedAt, time);
      }
    }

    // Webhook/saved Pathao fields are lifecycle-only. They may classify the
    // parcel as delivered/returned, but they never provide accounting money.
    const savedStatus = `${order.pathaoOrderStatusSlug || ""} ${order.pathaoOrderStatus || ""}`
      .toLowerCase()
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const savedReturned = savedStatus.includes("return");
    const savedDelivered = savedStatus.includes("deliver") && !savedReturned;
    const hasLifecycleEvent = deliveredAt >= 0 || returnedAt >= 0 || partialAt >= 0;

    const returned = returnedAt >= 0
      ? returnedAt >= deliveredAt
      : !hasLifecycleEvent && savedReturned;
    const delivered = deliveredAt >= 0
      ? deliveredAt > returnedAt
      : !hasLifecycleEvent && savedDelivered;
    const partial = !delivered && !returned && partialAt >= 0;

    const settlementVerified =
      order.pathaoPaymentStatus === "PAYMENT_DONE" &&
      Boolean(order.pathaoPaymentVerifiedAt);

    const codDue = numberValue(order.totalAmount);
    const codRevenue =
      delivered && settlementVerified
        ? Math.max(0, numberValue(order.pathaoSettlementCollectedAmount))
        : 0;
    const advanceRevenue =
      delivered && settlementVerified ? numberValue(order.advance) : 0;
    const revenue =
      delivered && settlementVerified ? codRevenue + advanceRevenue : 0;
    const billed = delivered ? codDue + numberValue(order.advance) : 0;

    let cogs = 0;
    let missingCost = 0;
    if (delivered && settlementVerified) {
      for (const item of order.items) {
        const result = cogsForItem(item);
        cogs += result.amount;
        if (result.missing) missingCost += 1;
      }
    }

    const deliveryBaseCost = settlementVerified
      ? numberValue(order.pathaoSettlementDeliveryFee)
      : 0;
    const codFeeCost = settlementVerified
      ? numberValue(order.pathaoSettlementCodFee)
      : 0;
    const parcelCourierCost = settlementVerified
      ? numberValue(order.pathaoSettlementTotalFee)
      : 0;

    const deliveryCost = delivered && settlementVerified ? parcelCourierCost : 0;
    const returnCost = returned && settlementVerified ? parcelCourierCost : 0;

    evaluated.push({
      order,
      delivered,
      returned,
      partial,
      latest: latest === "unknown" ? savedStatus || "unknown" : latest,
      revenue,
      codRevenue,
      advanceRevenue,
      billed,
      deliveryIncome:
        delivered && settlementVerified ? numberValue(order.deliveryCharge) : 0,
      cogs,
      deliveryBaseCost,
      codFeeCost,
      deliveryCost,
      returnCost,
      returnCollectedAmount: 0,
      missingCost,
      missingReturnFee: false,
      settlementVerified,
      feeSource: settlementVerified ? "SETTLEMENT" : "UNRESOLVED",
      assumed: false,
    });
  }

  const assumedOrders = new Map<string, Evaluated>();
  if (assumptionMode) {
    for (let i = 0; i < evaluated.length; i++) {
      const row = evaluated[i];
      const order = row.order;
      // Also include full-delivered but unpaid orders: they are pending in the
      // existing financial performance report. Never include returns/partials.
      if (row.returned || row.partial || !canAssumeDelivery(order, row.latest, row.settlementVerified)) continue;
      const cod = Math.max(0, numberValue(order.pathaoAuthorizedCodAmount ?? order.totalAmount));
      const advance = Math.max(0, numberValue(order.advance));
      const charge = Math.max(0, numberValue(order.deliveryCharge));
      let cogs = 0;
      let missingCost = 0;
      for (const item of order.items) {
        const result = cogsForItem(item);
        cogs += result.amount;
        if (result.missing) missingCost++;
      }
      const projected: Evaluated = {
        ...row,
        assumed: true,
        delivered: true,
        codRevenue: cod,
        advanceRevenue: advance,
        revenue: cod + advance,
        billed: numberValue(order.totalAmount) + advance,
        deliveryIncome: charge,
        cogs,
        missingCost,
        deliveryBaseCost: charge,
        codFeeCost: 0,
        deliveryCost: charge,
        returnCost: 0,
      };
      evaluated[i] = projected;
      assumedOrders.set(order.id, projected);
    }
  }

  const selected = evaluated
    .filter(
      (row) =>
        (!sourceId || row.order.sourceId === sourceId) &&
        (!courierId || row.order.pathaoCourierId === courierId)
    )
    .map(merchantSlice)
    .filter((row): row is Evaluated => Boolean(row));
  const delivered = selected.filter((row) => row.delivered);
  const returned = selected.filter((row) => row.returned);
  const settlementVerifiedCount = selected.filter((row) => row.settlementVerified).length;
  const unresolvedSettlementCount = selected.filter((row) => row.feeSource === "UNRESOLVED").length;
  const partialCount = selected.filter((row) => row.partial).length;
  const assumedSelected = selected.filter((row) => row.assumed);
  const assumedRevenue = assumedSelected.reduce((sum, row) => sum + row.revenue, 0);
  const assumedCourierCost = assumedSelected.reduce((sum, row) => sum + row.deliveryCost, 0);
  const toggleParams = new URLSearchParams({ from, to, sourceId, courierId, merchantId });
  if (!assumptionMode) toggleParams.set("assumption", "1");
  const assumptionHref = "/dashboard/profit-margin?" + toggleParams.toString();

  // Payment reconciliation is OMS-order based. Return consignment IDs can differ
  // from outbound consignment IDs, and payment CSV vs physical return may arrive
  // on different days.
  const selectedOrderIds = Array.from(new Set(selected.map((row) => row.order.id)));
  const [selectedReturnTracks, selectedSettlementRows] = selectedOrderIds.length
    ? await Promise.all([
        prisma.pathaoReturnTrack.findMany({
          where: { orderId: { in: selectedOrderIds } },
          select: {
            orderId: true,
            returnConsignmentId: true,
            processedAt: true,
          },
          orderBy: { processedAt: "asc" },
        }),
        prisma.pathaoSettlement.findMany({
          where: { orderId: { in: selectedOrderIds } },
          select: {
            orderId: true,
            consignmentId: true,
            orderStatus: true,
            paymentStatus: true,
            totalFee: true,
            updatedAt: true,
          },
          orderBy: { updatedAt: "asc" },
        }),
      ])
    : [[], []];

  const returnTrackByOrder = new Map<string, typeof selectedReturnTracks>();
  for (const row of selectedReturnTracks) {
    const list = returnTrackByOrder.get(row.orderId) || [];
    list.push(row);
    returnTrackByOrder.set(row.orderId, list);
  }

  const returnSettlementByOrder = new Map<string, typeof selectedSettlementRows>();
  for (const row of selectedSettlementRows) {
    if (!row.orderId) continue;
    const statusText = `${row.orderStatus || ""} ${row.paymentStatus || ""}`
      .toLowerCase()
      .replace(/[_-]+/g, " ");
    if (!statusText.includes("return")) continue;
    const list = returnSettlementByOrder.get(row.orderId) || [];
    list.push(row);
    returnSettlementByOrder.set(row.orderId, list);
  }

  const unsettledParcels = selected
    .filter((row) => !row.settlementVerified)
    .map((row) => ({
      orderId: row.order.id,
      invoiceId: row.order.invoiceId || row.order.id,
      consignmentId: row.order.pathaoConsignmentId || "N/A",
      sourceName: row.order.source?.name || "N/A",
      courierName: row.order.pathaoCourier?.name || "N/A",
      pathaoStatus:
        row.order.pathaoOrderStatus ||
        row.order.pathaoOrderStatusSlug ||
        row.latest ||
        "Pending",
    }));

  const returnReconciliation = selected
    .map((row) => {
      const physical = returnTrackByOrder.get(row.order.id) || [];
      const payment = returnSettlementByOrder.get(row.order.id) || [];
      if (!physical.length && !payment.length) return null;

      const reconciliationStatus =
        physical.length && payment.length
          ? "MATCHED"
          : payment.length
            ? "PAYMENT_FIRST"
            : "PHYSICAL_FIRST";

      return {
        orderId: row.order.id,
        invoiceId: row.order.invoiceId || row.order.id,
        outboundConsignmentId: row.order.pathaoConsignmentId || "N/A",
        paymentReturnIds: payment.map((item) => item.consignmentId),
        physicalReturnIds: physical.map((item) => item.returnConsignmentId),
        reconciliationStatus,
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));

  const allRevenue = evaluated
    .filter((row) => row.delivered)
    .reduce((sum, row) => sum + row.revenue, 0);

  const grossRevenue = delivered.reduce((sum, row) => sum + row.revenue, 0);
  const codRevenue = delivered.reduce((sum, row) => sum + row.codRevenue, 0);
  const advanceRevenue = delivered.reduce((sum, row) => sum + row.advanceRevenue, 0);
  const billedRevenue = delivered.reduce((sum, row) => sum + row.billed, 0);
  const customerDeliveryIncome = delivered.reduce(
    (sum, row) => sum + row.deliveryIncome,
    0
  );
  const merchandiseRevenue = Math.max(0, grossRevenue - customerDeliveryIncome);
  const productCogs = delivered.reduce((sum, row) => sum + row.cogs, 0);
  const deliveryBaseCost = selected.reduce(
    (sum, row) => sum + row.deliveryBaseCost,
    0
  );
  const codFeeCost = selected.reduce((sum, row) => sum + row.codFeeCost, 0);
  const deliveryCost = delivered.reduce(
    (sum, row) => sum + row.deliveryCost,
    0
  );
  const returnCost = returned.reduce((sum, row) => sum + row.returnCost, 0);
  const missingCostLines = delivered.reduce((sum, row) => sum + row.missingCost, 0);
  const missingReturnFees = returned.filter((row) => row.missingReturnFee).length;

  const filteredView = Boolean(sourceId || courierId || merchantFilterActive);
  const allocationShare = filteredView && allRevenue > 0
    ? Math.max(0, Math.min(1, grossRevenue / allRevenue))
    : filteredView
      ? 0
      : 1;

  const salaryMonths: Array<{ month: string; amount: number; used: number; days: number }> = [];
  let salaryTotal = 0;
  for (const month of monthKeys(from, to)) {
    const share = monthShare(month, from, to);
    let monthly = 0;

    for (const profile of salaryProfiles) {
      const snapshot = profile.salaryMonths.find(
        (row) => getBangladeshDateInputValue(row.monthDate).slice(0, 7) === month
      );
      const profileCreatedMonth = getBangladeshDateInputValue(profile.createdAt).slice(0, 7);
      if (!snapshot && month < profileCreatedMonth) continue;
      if (!snapshot && !profile.enabled) continue;

      const attendance = await getSalaryAttendance(profile.userId, month, snapshot?.baseSalary ?? profile.baseSalary, snapshot?.incrementAmount ?? profile.incrementAmount);
      const totals = snapshot
        ? calculateSalaryTotals({
            baseSalary: snapshot.baseSalary,
            incrementAmount: snapshot.incrementAmount,
            transactions: snapshot.transactions,
          })
        : calculateSalaryTotals({
            baseSalary: profile.baseSalary,
            incrementAmount: profile.incrementAmount,
            transactions: [],
          });

      if (attendance) {
        const earnedInRange = attendance.days.filter(day => day.date >= from && day.date <= to).reduce((sum, day) => sum + day.earned, 0);
        monthly += Math.max(0, earnedInRange + (totals.bonus - totals.fine) * share.share) + totals.liability * share.share;
      } else {
        monthly += (totals.salaryDue + totals.liability) * share.share;
      }
    }

    salaryMonths.push({ month, amount: monthly, used: share.used, days: share.days });
    salaryTotal += monthly;
  }

  function summarizeCost(bookType: "GENERAL" | "OFFICE") {
    const rows = financeRows.filter(
      (row) => row.bookType === bookType && row.entryType === "KHOROCH"
    );

    const monthlyRows = new Map<
      string,
      Array<(typeof rows)[number]>
    >();

    for (const row of rows) {
      const month = getBangladeshDateInputValue(row.costDate).slice(0, 7);
      const list = monthlyRows.get(month) || [];
      list.push(row);
      monthlyRows.set(month, list);
    }

    const categoryMap = new Map<string, CostCategory>();
    let raw = 0;
    let included = 0;
    let excluded = 0;

    for (const month of monthKeys(from, to)) {
      const share = monthShare(month, from, to);
      const monthRows = monthlyRows.get(month) || [];

      for (const row of monthRows) {
        const fullAmount = numberValue(row.amount);
        const appliedAmount = fullAmount * share.share;

        raw += appliedAmount;

        if (costIncluded(row.category)) {
          included += appliedAmount;
        } else {
          excluded += appliedAmount;
        }

        const current = categoryMap.get(row.category) || {
          category: row.category,
          amount: 0,
          entries: 0,
        };
        current.amount += appliedAmount;
        current.entries += 1;
        categoryMap.set(row.category, current);
      }
    }

    return {
      raw,
      included,
      excluded,
      categories: Array.from(categoryMap.values()).sort(
        (a, b) => b.amount - a.amount
      ),
    };
  }

  const daily = summarizeCost("GENERAL");
  const office = summarizeCost("OFFICE");

  const dollarByDay = new Map<string, { usd: number; bdt: number }>();
  for (const row of dollarRates) {
    const key = getBangladeshDateInputValue(row.rateDate);
    const current = dollarByDay.get(key) || { usd: 0, bdt: 0 };
    current.usd += numberValue(row.usdAmount);
    current.bdt += numberValue(row.bdtAmount);
    dollarByDay.set(key, current);
  }

  // Source attribution for ads follows the saved Meta campaign mapping.
  // When one campaign maps to multiple Sources, use delivered order share for
  // that mapped parent product in the selected webhook period.
  const parentSourceDeliveredCounts = new Map<string, number>();
  for (const row of evaluated) {
    if (!row.delivered) continue;
    const parentIds = new Set(
      row.order.items
        .map((item) => item.product?.parent.id)
        .filter((id): id is string => Boolean(id))
    );
    for (const parentId of parentIds) {
      const key = parentId + "::" + row.order.sourceId;
      parentSourceDeliveredCounts.set(
        key,
        (parentSourceDeliveredCounts.get(key) || 0) + 1
      );
    }
  }

  const missingRateDays = new Set<string>();
  const unsupportedAdCurrencies = new Set<string>();
  const adMap = new Map<string, AdsRow>();
  const parentAdsSourceAttributed = new Map<string, number>();
  type ParentCampaignGroup = {
    key: string;
    names: Set<string>;
    sourceIds: Set<string>;
  };
  const parentCampaignGroups = new Map<
    string,
    Map<string, ParentCampaignGroup>
  >();
  let adsTotal = 0;
  let csvAdsTotal = 0;
  let metaAdsTotal = 0;
  let adsSourceAttributed = 0;
  let unmappedAdsForSource = 0;

  // Partial merchant allocations are saved for this exact report period.
  // Allocate the saved period amount proportionally across that campaign's
  // daily spend rows so date-level currency conversion remains correct.
  const campaignPeriodSpend = new Map<string, number>();
  for (const row of adsRowsRaw) {
    campaignPeriodSpend.set(
      row.campaign.id,
      (campaignPeriodSpend.get(row.campaign.id) || 0) +
        numberValue(row.amountSpent)
    );
  }

  for (const row of adsRowsRaw) {
    const currency = String(row.currency || "USD").toUpperCase();
    const amount = numberValue(row.amountSpent);
    let bdt = 0;

    if (currency === "BDT" || currency === "TK" || currency === "TAKA") {
      bdt = amount;
    } else if (currency === "USD") {
      const day = getBangladeshDateInputValue(row.spendDate);
      const rateRow = dollarByDay.get(day);
      const dailyRate = rateRow && rateRow.usd > 0 ? rateRow.bdt / rateRow.usd : 0;
      const rate = dailyRate > 0 ? dailyRate : defaultDollarRate;
      if (dailyRate <= 0 && amount > 0) missingRateDays.add(day);
      bdt = amount * rate;
    } else if (amount > 0) {
      unsupportedAdCurrencies.add(currency);
    }

    adsTotal += bdt;
    if (row.id.startsWith("CSV:")) csvAdsTotal += bdt; else metaAdsTotal += bdt;
    let sourceAmount = bdt;
    const mapping = row.campaign.mapping;

    if (merchantFilterActive) {
      const mappingMerchantId = mapping?.merchantId || null;
      const allocation = mapping?.merchantAllocations?.[0] || null;
      const totalCampaignSpend = Math.max(
        0,
        campaignPeriodSpend.get(row.campaign.id) || 0
      );
      const partialShare =
        allocation && totalCampaignSpend > 0
          ? Math.max(
              0,
              Math.min(
                1,
                numberValue(allocation.amountUsd) / totalCampaignSpend
              )
            )
          : 0;

      let merchantShare = 0;
      const selectedIsPartial =
        Boolean(allocation) && allocation?.merchantId === merchantId;
      const selectedIsMain = omsMerchantSelected
        ? mappingMerchantId === null
        : mappingMerchantId === merchantId;

      if (selectedIsPartial) {
        merchantShare = partialShare;
      } else if (selectedIsMain) {
        merchantShare = 1 - partialShare;
      }

      sourceAmount = bdt * merchantShare;
    }

    if (sourceId && sourceAmount > 0) {
      if (!mapping) {
        sourceAmount = 0;
        unmappedAdsForSource += bdt;
      } else {
        const mappedSourceIds = mapping.sources.map((item) => item.sourceId);
        if (!mappedSourceIds.includes(sourceId)) {
          sourceAmount = 0;
        } else if (mappedSourceIds.length > 1) {
          const counts = mappedSourceIds.map(
            (mappedSourceId) =>
              parentSourceDeliveredCounts.get(
                mapping.productParentId + "::" + mappedSourceId
              ) || 0
          );
          const totalCount = counts.reduce((sum, count) => sum + count, 0);
          const selectedIndex = mappedSourceIds.indexOf(sourceId);
          const sourceShare =
            totalCount > 0
              ? counts[selectedIndex] / totalCount
              : 1 / mappedSourceIds.length;
          sourceAmount *= sourceShare;
        }
      }
    }

    adsSourceAttributed += sourceAmount;

    if (mapping?.productParentId && sourceAmount > 0) {
      parentAdsSourceAttributed.set(
        mapping.productParentId,
        (parentAdsSourceAttributed.get(mapping.productParentId) || 0) +
          sourceAmount
      );

      const groupKey = mapping.reportGroupId
        ? "GROUP::" + mapping.reportGroupId
        : "CAMPAIGN::" + row.campaign.id;
      const parentGroups =
        parentCampaignGroups.get(mapping.productParentId) ||
        new Map<string, ParentCampaignGroup>();
      const campaignGroup =
        parentGroups.get(groupKey) ||
        {
          key: groupKey,
          names: new Set<string>(),
          sourceIds: new Set<string>(),
        };
      campaignGroup.names.add(row.campaignNameSnapshot);
      for (const source of mapping.sources) {
        campaignGroup.sourceIds.add(source.sourceId);
      }
      parentGroups.set(groupKey, campaignGroup);
      parentCampaignGroups.set(mapping.productParentId, parentGroups);
    }

    const key = row.campaign.id + "::" + row.adAccount.id;
    const current = adMap.get(key) || {
      key,
      campaign: row.campaignNameSnapshot,
      account: row.adAccount.name,
      periodAmount: 0,
      appliedAmount: 0,
    };
    current.periodAmount += bdt;
    current.appliedAmount += sourceAmount;
    adMap.set(key, current);
  }

  // Campaigns do not have a courier dimension. Only the courier slice of the
  // already source-attributed ad cost is applied when a Courier is selected.
  let courierAdsShare = 1;
  if (courierId) {
    const denominator = evaluated
      .filter(
        (row) =>
          row.delivered &&
          (!sourceId || row.order.sourceId === sourceId)
      )
      .map(merchantSlice)
      .filter((row): row is Evaluated => Boolean(row))
      .reduce((sum, row) => sum + row.revenue, 0);
    courierAdsShare =
      denominator > 0
        ? Math.max(0, Math.min(1, grossRevenue / denominator))
        : 0;
  }

  const salaryApplied = salaryTotal * allocationShare;
  const dailyApplied = daily.included * allocationShare;
  const officeApplied = office.included * allocationShare;
  const adsApplied = adsSourceAttributed * courierAdsShare;
  const courierCost = deliveryCost + returnCost;
  const netProfit =
    grossRevenue -
    productCogs -
    courierCost -
    adsApplied -
    salaryApplied -
    dailyApplied -
    officeApplied;
  const netMargin = grossRevenue > 0 ? (netProfit / grossRevenue) * 100 : 0;

  if (snapshot) {
    const bySource = new Map<string, ProfitSnapshot["sources"][number]>();
    for (const row of selected) {
      const name = row.order.source?.name || "Unknown";
      const item = bySource.get(row.order.sourceId) || { name, shipped: 0, delivered: 0, returned: 0, revenue: 0, contribution: 0 };
      item.shipped++;
      if (row.settlementVerified && row.delivered) item.delivered++;
      if (row.settlementVerified && row.returned) item.returned++;
      item.revenue += row.revenue;
      item.contribution += row.revenue - row.cogs - row.deliveryCost - row.returnCost;
      bySource.set(row.order.sourceId, item);
    }
    return {
      from, to, shipped: selected.length, verified: settlementVerifiedCount,
      verifiedDelivered: delivered.filter(row => row.settlementVerified).length,
      verifiedReturned: returned.filter(row => row.settlementVerified).length,
      partial: partialCount, revenue: grossRevenue, cogs: productCogs, deliveryCost, returnCost,
      ads: adsApplied, salary: salaryApplied, daily: dailyApplied, office: officeApplied,
      net: netProfit, missingCosts: missingCostLines, unsupportedCurrencies: [...unsupportedAdCurrencies],
      sources: [...bySource.values()].sort((a,b) => b.contribution-a.contribution),
    };
  }


  // Parent Code Performance is invoice-date based, not webhook-callback-date based.
  // The invoice population comes from Pathao-submitted orders whose Ready To Ship
  // business date is inside the selected range. Pathao events are then used only
  // to classify those exact invoices by their latest verified outcome currently available.
  const performanceOrders = await prisma.order.findMany({
    where: {
      readyToShipAt: { gte: start, lte: end },
      pathaoConsignmentId: { not: null },
      ...(sourceId ? { sourceId } : {}),
      ...(courierId ? { pathaoCourierId: courierId } : {}),
      ...(merchantFilterActive
        ? {
            items: {
              some: {
                product: {
                  parent: omsMerchantSelected
                    ? { merchantId: null }
                    : { merchantId },
                },
              },
            },
          }
        : {}),
    },
    select: {
      id: true,
      invoiceId: true,
      sourceId: true,
      pathaoCourierId: true,
      totalAmount: true,
      advance: true,
      deliveryCharge: true,
      pathaoDeliveryFee: true,
      pathaoAmountToCollect: true,
      pathaoAuthorizedCodAmount: true,
      pathaoOrderStatus: true,
      pathaoOrderStatusSlug: true,
      pathaoPaymentStatus: true,
      pathaoPaymentVerifiedAt: true,
      pathaoSettlementCollectedAmount: true,
      pathaoSettlementDeliveryFee: true,
      pathaoSettlementCodFee: true,
      pathaoSettlementTotalFee: true,
      source: { select: { id: true, name: true, type: true } },
      items: {
        select: {
          id: true,
          quantity: true,
          lineTotal: true,
          productSku: true,
          productName: true,
          product: {
            select: {
              id: true,
              inventoryKind: true,
              purchasePrice: true,
              unitsPerSale: true,
              parent: {
                select: {
                  id: true,
                  sku: true,
                  name: true,
                  stockMode: true,
                  merchantId: true,
                  purchasePrice: true,
                },
              },
              bundleComponents: {
                select: {
                  units: true,
                  componentProduct: { select: { purchasePrice: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  const performanceOrderIds = performanceOrders.map((order) => order.id);
  const performanceWebhooks = performanceOrderIds.length
    ? await prisma.pathaoWebhookEvent.findMany({
        where: {
          signatureValid: true,
          processed: true,
          orderId: { in: performanceOrderIds },
        },
        orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          orderId: true,
          eventName: true,
          receivedAt: true,
          rawPayload: true,
        },
      })
    : [];

  const performanceEventMap = new Map<string, typeof performanceWebhooks>();
  for (const webhook of performanceWebhooks) {
    if (!webhook.orderId) continue;
    const list = performanceEventMap.get(webhook.orderId) || [];
    list.push(webhook);
    performanceEventMap.set(webhook.orderId, list);
  }

  type PerformanceOrder = {
    order: (typeof performanceOrders)[number];
    latest: string;
    delivered: boolean;
    returnedToMerchant: boolean;
    cancelled: boolean;
    pending: boolean;
    deliveryCost: number;
    returnCost: number;
    realizedMerchandise: number;
    assumed: boolean;
  };

  const performanceEvaluated: PerformanceOrder[] = performanceOrders.map(
    (order) => {
      const events = performanceEventMap.get(order.id) || [];

      let latest = "";
      let latestAt = -1;
      let deliveredAt = -1;
      let returnedAt = -1;
      let cancelledAt = -1;

      for (const webhook of events) {
        const name = eventName(webhook.eventName);
        const time = webhook.receivedAt.getTime();

        if (time >= latestAt) {
          latestAt = time;
          latest = name;
        }

        if (name === "order.delivered" || name === "delivered") {
          deliveredAt = Math.max(deliveredAt, time);
        }

        if (
          name === "order.returned-to-merchant" ||
          name === "returned-to-merchant" ||
          name === "order.paid-return" ||
          name === "paid-return" ||
          name === "order.returned" ||
          name === "returned" ||
          name === "order.return"
        ) {
          returnedAt = Math.max(returnedAt, time);
        }

        if (name.includes("cancel")) {
          cancelledAt = Math.max(cancelledAt, time);
        }
      }

      const savedStatus = `${order.pathaoOrderStatusSlug || ""} ${order.pathaoOrderStatus || ""}`
        .toLowerCase()
        .replace(/[_-]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      const eventOutcomeAt = Math.max(deliveredAt, returnedAt, cancelledAt);
      const hasEventOutcome = eventOutcomeAt >= 0;
      const returnedToMerchant = hasEventOutcome
        ? returnedAt >= 0 && returnedAt === eventOutcomeAt
        : savedStatus.includes("return");
      const cancelled = hasEventOutcome
        ? cancelledAt >= 0 && cancelledAt === eventOutcomeAt
        : savedStatus.includes("cancel");
      const delivered = hasEventOutcome
        ? deliveredAt >= 0 && deliveredAt === eventOutcomeAt
        : savedStatus.includes("deliver") &&
          !savedStatus.includes("return") &&
          !savedStatus.includes("cancel");
      const pending = !delivered && !returnedToMerchant && !cancelled;

      const paymentVerified =
        order.pathaoPaymentStatus === "PAYMENT_DONE" &&
        Boolean(order.pathaoPaymentVerifiedAt);

      const projected = assumedOrders.get(order.id);
      if (projected) {
        return {
          order,
          latest: projected.latest,
          delivered: true,
          returnedToMerchant: false,
          cancelled: false,
          pending: false,
          deliveryCost: projected.deliveryCost,
          returnCost: 0,
          realizedMerchandise: Math.max(0, projected.revenue - projected.deliveryIncome),
          assumed: true,
        };
      }

      const collectedAmount = paymentVerified
        ? numberValue(order.pathaoSettlementCollectedAmount)
        : 0;
      const realizedRevenue =
        delivered && paymentVerified
          ? collectedAmount + numberValue(order.advance)
          : 0;
      const realizedMerchandise =
        delivered && paymentVerified
          ? Math.max(0, realizedRevenue - numberValue(order.deliveryCharge))
          : 0;

      const totalSettlementFee = paymentVerified
        ? numberValue(order.pathaoSettlementTotalFee)
        : 0;

      return {
        order,
        latest: latest || savedStatus || "unknown",
        delivered,
        returnedToMerchant,
        cancelled,
        pending,
        deliveryCost:
          delivered && paymentVerified ? totalSettlementFee : 0,
        returnCost:
          returnedToMerchant && paymentVerified ? totalSettlementFee : 0,
        realizedMerchandise,
        assumed: false,
      };
    }
  );

  type ProductAccumulator = {
    parentId: string;
    parentSku: string;
    parentName: string;
    sku: string;
    name: string;
    sourceId: string;
    sourceName: string;
    sourceType: string;
    qty: number;
    invoiceIds: Set<string>;
    deliveredInvoiceIds: Set<string>;
    returnedToMerchantInvoiceIds: Set<string>;
    cancelledInvoiceIds: Set<string>;
    pendingInvoiceIds: Set<string>;
    deliveredProductQty: number;
    returnCharge: number;
    deliveryCost: number;
    invoicedTotal: number;
    merchandiseSales: number;
    cogs: number;
  };

  function newAccumulator(input: {
    parentId: string;
    parentSku: string;
    parentName: string;
    sku: string;
    name: string;
    sourceId?: string;
    sourceName?: string;
    sourceType?: string;
  }): ProductAccumulator {
    return {
      ...input,
      sourceId: input.sourceId || "",
      sourceName: input.sourceName || "",
      sourceType: input.sourceType || "",
      qty: 0,
      invoiceIds: new Set<string>(),
      deliveredInvoiceIds: new Set<string>(),
      returnedToMerchantInvoiceIds: new Set<string>(),
      cancelledInvoiceIds: new Set<string>(),
      pendingInvoiceIds: new Set<string>(),
      deliveredProductQty: 0,
      returnCharge: 0,
      deliveryCost: 0,
      invoicedTotal: 0,
      merchandiseSales: 0,
      cogs: 0,
    };
  }

  const parentProductMap = new Map<string, ProductAccumulator>();
  const childProductMap = new Map<string, ProductAccumulator>();

  for (const row of performanceEvaluated) {
    const performanceItems = merchantFilterActive
      ? row.order.items.filter((item) => {
          const ownerId = item.product?.parent.merchantId || null;
          return omsMerchantSelected
            ? ownerId === null
            : ownerId === merchantId;
        })
      : row.order.items;
    const lineTotal = (assumptionMode ? row.order.items : performanceItems).reduce(
      (sum, item) => sum + numberValue(item.lineTotal),
      0
    );
    const invoiceTotal =
      numberValue(row.order.totalAmount) + numberValue(row.order.advance);
    const realizedMerchandise = row.realizedMerchandise;
    const returnedToMerchantStatus = row.returnedToMerchant;
    const cancelledStatus = row.cancelled;
    const deliveredStatus =
      row.delivered &&
      (row.assumed || (row.order.pathaoPaymentStatus === "PAYMENT_DONE" &&
      Boolean(row.order.pathaoPaymentVerifiedAt)));

    for (const item of row.order.items) {
      if (merchantFilterActive) {
        const ownerId = item.product?.parent.merchantId || null;
        const matches = omsMerchantSelected
          ? ownerId === null
          : ownerId === merchantId;
        if (!matches) continue;
      }

      const qty = Math.max(0, Number(item.quantity || 0));
      if (qty <= 0) continue;

      const parentId =
        item.product?.parent.id || "legacy::" + item.productSku;
      const parentSku = item.product?.parent.sku || item.productSku;
      const parentName = item.product?.parent.name || item.productName;
      const childSku = item.productSku;
      const childName = item.productName;
      const share =
        lineTotal > 0
          ? numberValue(item.lineTotal) / lineTotal
          : 1 / Math.max(1, assumptionMode ? row.order.items.length : performanceItems.length);

      const parent =
        parentProductMap.get(parentId) ||
        newAccumulator({
          parentId,
          parentSku,
          parentName,
          sku: parentSku,
          name: parentName,
        });
      const childKey =
        parentId + "::" + childSku + "::" + row.order.source.id;
      const child =
        childProductMap.get(childKey) ||
        newAccumulator({
          parentId,
          parentSku,
          parentName,
          sku: childSku,
          name: childName,
          sourceId: row.order.source.id,
          sourceName: row.order.source.name,
          sourceType: row.order.source.type,
        });

      for (const current of [parent, child]) {
        current.qty += qty;
        current.invoiceIds.add(row.order.id);
        current.invoicedTotal += invoiceTotal * share;
        current.returnCharge += row.returnCost * share;
        current.deliveryCost += row.deliveryCost * share;

        if (deliveredStatus) {
          current.deliveredInvoiceIds.add(row.order.id);
          current.deliveredProductQty += qty;
        } else if (returnedToMerchantStatus) {
          current.returnedToMerchantInvoiceIds.add(row.order.id);
        } else if (cancelledStatus) {
          current.cancelledInvoiceIds.add(row.order.id);
        } else {
          current.pendingInvoiceIds.add(row.order.id);
        }

        if (deliveredStatus) {
          current.merchandiseSales += realizedMerchandise * share;
          current.cogs += cogsForItem(item).amount;
        }
      }

      parentProductMap.set(parentId, parent);
      childProductMap.set(childKey, child);
    }
  }

  const parentAdsApplied = new Map<string, number>();
  for (const [parentId, amount] of parentAdsSourceAttributed) {
    parentAdsApplied.set(parentId, amount * courierAdsShare);
  }

  function campaignLabelsFor(parentId: string, childSourceId?: string) {
    const groups = parentCampaignGroups.get(parentId);
    if (!groups) return [] as string[];

    return Array.from(groups.values())
      .filter(
        (group) =>
          !childSourceId ||
          group.sourceIds.size === 0 ||
          group.sourceIds.has(childSourceId)
      )
      .map((group) => {
        const names = Array.from(group.names).sort((a, b) =>
          a.localeCompare(b)
        );
        return names.length > 1
          ? "Connected: " + names.join(" + ")
          : names[0] || "Mapped campaign";
      })
      .sort((a, b) => a.localeCompare(b));
  }

  function finishProductRow(
    row: ProductAccumulator,
    adsCost: number,
    campaignNames: string[]
  ): ProductPerformanceChildRow {
    const grossProfit =
      row.merchandiseSales - row.cogs - row.deliveryCost;
    const totalInvoices = row.invoiceIds.size;
    const deliveredInvoices = row.deliveredInvoiceIds.size;

    return {
      key:
        row.parentId +
        "::" +
        row.sku +
        (row.sourceId ? "::" + row.sourceId : ""),
      sku: row.sku,
      name: row.name,
      sourceName: row.sourceName,
      sourceType: row.sourceType,
      campaignNames,
      qty: row.qty,
      totalInvoices,
      deliveredInvoices,
      returnedToMerchantInvoices: row.returnedToMerchantInvoiceIds.size,
      cancelledInvoices: row.cancelledInvoiceIds.size,
      pendingInvoices: row.pendingInvoiceIds.size,
      deliveredProductQty: row.deliveredProductQty,
      returnCharge: row.returnCharge,
      deliveryCost: row.deliveryCost,
      invoicedTotal: row.invoicedTotal,
      adsCost,
      merchandiseSales: row.merchandiseSales,
      cogs: row.cogs,
      grossProfit,
      margin:
        row.merchandiseSales > 0
          ? (grossProfit / row.merchandiseSales) * 100
          : 0,
      deliveryPercentage:
        totalInvoices > 0 ? (deliveredInvoices / totalInvoices) * 100 : 0,
      costPerDeliveredProduct:
        row.deliveredProductQty > 0
          ? adsCost / row.deliveredProductQty
          : 0,
    };
  }

  const productRows: ParentProductPerformanceRow[] = Array.from(
    parentProductMap.values()
  )
    .map((parent) => {
      const adsCost = parentAdsApplied.get(parent.parentId) || 0;
      const childAccumulators = Array.from(childProductMap.values()).filter(
        (child) => child.parentId === parent.parentId
      );
      const allocationDenominator =
        parent.deliveredProductQty > 0
          ? parent.deliveredProductQty
          : parent.qty;

      const children = childAccumulators
        .map((child) => {
          const basis =
            parent.deliveredProductQty > 0
              ? child.deliveredProductQty
              : child.qty;
          const childAds =
            allocationDenominator > 0
              ? adsCost * (basis / allocationDenominator)
              : 0;
          return finishProductRow(
            child,
            childAds,
            campaignLabelsFor(parent.parentId, child.sourceId)
          );
        })
        .sort(
          (a, b) =>
            b.deliveredInvoices - a.deliveredInvoices ||
            b.deliveredProductQty - a.deliveredProductQty ||
            b.qty - a.qty ||
            a.sku.localeCompare(b.sku) ||
            a.sourceName.localeCompare(b.sourceName)
        );

      return {
        ...finishProductRow(
          parent,
          adsCost,
          campaignLabelsFor(parent.parentId)
        ),
        parentId: parent.parentId,
        children,
      };
    })
    .sort(
      (a, b) =>
        b.merchandiseSales - a.merchandiseSales ||
        b.deliveredInvoices - a.deliveredInvoices ||
        a.sku.localeCompare(b.sku)
    );

  const productAttributedAds = Array.from(parentProductMap.keys()).reduce(
    (sum, parentId) => sum + (parentAdsApplied.get(parentId) || 0),
    0
  );

  function operationRows(kind: "source" | "courier") {
    const map = new Map<string, OperationRow>();
    for (const row of selected) {
      const id = kind === "source"
        ? row.order.source.id
        : row.order.pathaoCourier?.id || "NO_COURIER";
      const name = kind === "source"
        ? row.order.source.name
        : row.order.pathaoCourier?.name || "No Pathao courier";
      const current = map.get(id) || {
        id,
        name,
        delivered: 0,
        returned: 0,
        revenue: 0,
        cogs: 0,
        deliveryCost: 0,
        returnCost: 0,
      };
      if (row.delivered) {
        current.delivered += 1;
        current.revenue += row.revenue;
        current.cogs += row.cogs;
        current.deliveryCost += row.deliveryCost;
      }
      if (row.returned) {
        current.returned += 1;
        current.returnCost += row.returnCost;
      }
      map.set(id, current);
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }

  const sourceRows = operationRows("source");
  const courierRows = operationRows("courier");
  const adsRows = Array.from(adMap.values())
    .map((row) => ({
      ...row,
      appliedAmount: row.appliedAmount * courierAdsShare,
    }))
    .sort((a, b) => b.appliedAmount - a.appliedAmount);

  const selectedSource = sources.find((row) => row.id === sourceId)?.name || "All Sources";
  const selectedCourier = couriers.find((row) => row.id === courierId)?.name || "All Pathao Couriers";
  const selectedMerchant = !merchantId
    ? "All Merchants"
    : omsMerchantSelected
      ? "OMS"
      : merchants.find((row) => row.id === merchantId)?.name || "Selected Merchant";

  const warnings: string[] = [];
  if (reconciledAds.excludedMetaRows || reconciledAds.excludedCsvUploads) {
    warnings.push("Ads cost overlap protection: " + reconciledAds.excludedMetaRows + " Meta daily row(s) and " + reconciledAds.excludedCsvUploads + " overlapping/duplicate legacy CSV upload(s) were excluded. Distinct CSV files are added; their selected account/day takes precedence over Meta. Legacy CSV is a fallback on uncovered days.");
  }
  const unattributedProductAds = Math.max(
    0,
    adsApplied - productAttributedAds
  );
  if (unattributedProductAds > 0.01) {
    warnings.push(
      taka(unattributedProductAds) +
        " of applied ads spend has no usable Parent Product mapping, so it remains in company P&L but is not assigned to a Parent Code row."
    );
  }
  if (missingCostLines) {
    warnings.push(
      String(missingCostLines) +
        " delivered product line(s) have no usable purchase cost; profit is overstated until Product Master cost is updated."
    );
  }
  if (missingReturnFees) {
    warnings.push(
      String(missingReturnFees) +
        " returned order(s) have no usable Pathao delivery fee; returned courier cost may be understated."
    );
  }
  if (missingRateDays.size) {
    warnings.push(
      "Missing USD rate for " +
        Array.from(missingRateDays).sort().join(", ") +
        "; ads spend uses the configured default dollar rate (Tk " + defaultDollarRate.toFixed(2) + "/USD)."
    );
  }
  if (unsupportedAdCurrencies.size) {
    warnings.push(
      "Unsupported ad currency: " +
        Array.from(unsupportedAdCurrencies).sort().join(", ") +
        ". Add a conversion rule before relying on those campaign costs."
    );
  }
  if (partialCount) {
    warnings.push(
      String(partialCount) +
        " Partial Delivery order(s) are excluded from realized revenue/COGS because OMS does not know the exact accepted items."
    );
  }
  if (filteredView) {
    warnings.push(
      "Salary, Daily Costing and Office Daily Costing are shared overhead. This filtered view applies " +
        (allocationShare * 100).toFixed(2) +
        "% of those costs using the selected slice's share of company delivered revenue."
    );
  }
  if (merchantFilterActive) {
    warnings.push(
      selectedMerchant +
        " filter uses Product Parent ownership for orders. Ads cost also respects saved Partial Merchant allocations for the selected Ads Cost period; the Main Merchant receives only the remaining ad spend."
    );
  }
  if (sourceId) {
    warnings.push(
      "Ads costs follow saved campaign-to-Source mappings. Multi-Source campaigns are split by delivered order count for the mapped parent product in this date range."
    );
    if (unmappedAdsForSource > 0) {
      warnings.push(
        taka(unmappedAdsForSource) +
          " of ads spend has no campaign Source mapping and is excluded from this Source-filtered view."
      );
    }
  }
  if (courierId) {
    warnings.push(
      "Ad campaigns have no courier field. " +
        (courierAdsShare * 100).toFixed(2) +
        "% of the Source-attributed ad spend is applied to this courier using delivered-revenue share."
    );
  }
  const excludedDuplicates = daily.excluded + office.excluded;
  if (excludedDuplicates) {
    warnings.push(
      taka(excludedDuplicates) +
        " of Salary/Salary Advance/Product Purchase cash-book entries is shown but not deducted again, preventing double counting against Salary and Product COGS."
    );
  }

  const filteredStatusCounts = new Map<string, number>();
  for (const row of selected) {
    filteredStatusCounts.set(row.latest, (filteredStatusCounts.get(row.latest) || 0) + 1);
  }
  const topStatuses = Array.from(filteredStatusCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-slate-950">Profit Margin</h1>
          <p className="mt-1 text-sm text-slate-500">
            Daily cohort profit/loss based on invoices submitted to Pathao in the selected period,
            using their latest verified Pathao outcome, Product Master buying cost, Meta and CSV ads,
            salary and daily operating costs.
          </p>
          </div>
          <a href={assumptionHref} role="switch" aria-label="Assumption mode" aria-checked={assumptionMode}
            className={"inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold " + (assumptionMode ? "border-amber-400 bg-amber-100 text-amber-950" : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100")}>
            <span className={"relative inline-flex h-5 w-9 items-center rounded-full " + (assumptionMode ? "bg-amber-600" : "bg-slate-400")}><span className={"absolute h-4 w-4 rounded-full bg-white shadow " + (assumptionMode ? "right-0.5" : "left-0.5")} /></span>
            Assumption {assumptionMode ? "ON" : "OFF"}
          </a>
        </div>
      </section>

      <section className="rounded-3xl border bg-white p-5 shadow-sm">
        <form className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
          {assumptionMode ? <input type="hidden" name="assumption" value="1" /> : null}
          <label className="space-y-2 text-sm">
            <span className="font-medium">From</span>
            <input name="from" type="date" defaultValue={from} className="w-full rounded-xl border px-3 py-2.5" />
          </label>
          <label className="space-y-2 text-sm">
            <span className="font-medium">To</span>
            <input name="to" type="date" defaultValue={to} className="w-full rounded-xl border px-3 py-2.5" />
          </label>
          <label className="space-y-2 text-sm">
            <span className="font-medium">Source</span>
            <select name="sourceId" defaultValue={sourceId} className="w-full rounded-xl border px-3 py-2.5">
              <option value="">All Sources</option>
              {sources.map((row) => <option key={row.id} value={row.id}>{row.name} ({row.type})</option>)}
            </select>
          </label>
          <label className="space-y-2 text-sm">
            <span className="font-medium">Courier</span>
            <select name="courierId" defaultValue={courierId} className="w-full rounded-xl border px-3 py-2.5">
              <option value="">All Pathao Couriers</option>
              {couriers.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
          <label className="space-y-2 text-sm">
            <span className="font-medium">Merchant</span>
            <select name="merchantId" defaultValue={merchantId} className="w-full rounded-xl border px-3 py-2.5">
              <option value="">All Merchants</option>
              <option value="__OMS__">OMS</option>
              {merchants.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </select>
          </label>
          <button className="self-end rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white">
            Apply Filters
          </button>
        </form>
        <p className="mt-3 text-xs text-slate-500">
          Profit period: {from} to {to} · {selectedMerchant} · {selectedSource} · {selectedCourier}.
          Order cohort is based on Ready-to-Ship / Pathao-submitted date. The latest verified Pathao outcome currently available is used, even if that status arrived after the selected date.
        </p>
      </section>

      {assumptionMode ? (
        <section className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-bold">ASSUMPTION MODE · Projected report, not verified profit</p>
          <p className="mt-1">Eligible unpaid parcels are treated as fully delivered, including delivered parcels awaiting payment. Returns, cancellations, partial returns and partial deliveries are not projected. Verified CSV amounts remain unchanged.</p>
          <p className="mt-1">Estimated COD uses OMS order total or authorized COD override plus customer advance. OMS customer delivery charge is used as an estimated courier fee; extra COD fees are not estimated. Actual courier fees may differ.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <MiniStat label="Assumed delivered parcels" value={String(assumedSelected.length)} />
            <MiniStat label="Projected additional revenue" value={taka(assumedRevenue)} />
            <MiniStat label="Estimated additional courier cost" value={taka(assumedCourierCost)} />
          </div>
          <p className="mt-2 text-xs">No order, payment or inventory records are changed. Turn Assumption OFF to restore the original report.</p>
        </section>
      ) : null}

      {unresolvedSettlementCount > 0 ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">Need to upload Pathao payment file</p>
                <p className="mt-1">
                  {unresolvedSettlementCount} parcel(s) in this report are not payment-verified.
                  Webhook is used only for status tracking. {assumptionMode ? "Eligible unverified parcels contribute estimates only in this projected view; payment remains unsettled." : "Unverified parcels contribute no Pathao collected amount or courier fee to Profit Margin."}
                </p>
              </div>
            </div>
            <a
              href="/dashboard/pathao-payment-settlement"
              className="shrink-0 rounded-xl bg-slate-900 px-4 py-2.5 text-center text-sm font-semibold text-white"
            >
              Open Payment Settlement
            </a>
          </div>
        </section>
      ) : selected.length > 0 ? (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <strong>PAYMENT VERIFIED:</strong> all {settlementVerifiedCount} parcel(s) in this report
          use settlement CSV accounting values.
        </section>
      ) : null}

      {unsettledParcels.length ? (
        <section className="overflow-hidden rounded-3xl border border-amber-200 bg-white shadow-sm">
          <div className="border-b border-amber-100 bg-amber-50 px-5 py-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-amber-950">
                  Payment Not Settled · Selected Date
                </h2>
                <p className="mt-1 text-sm text-amber-800">
                  These {unsettledParcels.length} parcel(s) are in the selected Ready-to-Ship cohort
                  but do not yet have a verified Pathao payment CSV match.
                </p>
              </div>
              <a
                href="/dashboard/pathao-payment-settlement"
                className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
              >
                Open Payment Settlement
              </a>
            </div>
          </div>
          <div className="max-h-[420px] overflow-auto">
            <table className="min-w-[900px] w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">OMS Invoice</th>
                  <th className="px-5 py-3">Pathao CID</th>
                  <th className="px-5 py-3">Source</th>
                  <th className="px-5 py-3">Courier</th>
                  <th className="px-5 py-3">Latest Status</th>
                  <th className="px-5 py-3">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {unsettledParcels.map((row) => (
                  <tr key={row.orderId}>
                    <td className="px-5 py-3 font-semibold text-slate-900">{row.invoiceId}</td>
                    <td className="px-5 py-3">{row.consignmentId}</td>
                    <td className="px-5 py-3">{row.sourceName}</td>
                    <td className="px-5 py-3">{row.courierName}</td>
                    <td className="px-5 py-3">{row.pathaoStatus}</td>
                    <td className="px-5 py-3">
                      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                        NOT SETTLED
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {returnReconciliation.length ? (
        <section className="overflow-hidden rounded-3xl border bg-white shadow-sm">
          <div className="border-b px-5 py-4 sm:px-6">
            <h2 className="text-lg font-bold text-slate-900">Pathao Return Cross-Match</h2>
            <p className="mt-1 text-sm text-slate-500">
              Payment CSV return rows are cross-matched with physically received parcels from Pathao Return Track by OMS order.
            </p>
          </div>
          <div className="max-h-[420px] overflow-auto">
            <table className="min-w-[980px] w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">OMS Invoice</th>
                  <th className="px-5 py-3">Outbound CID</th>
                  <th className="px-5 py-3">Payment Return CID</th>
                  <th className="px-5 py-3">Physical Return CID</th>
                  <th className="px-5 py-3">Cross-Match</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {returnReconciliation.map((row) => {
                  const tone =
                    row.reconciliationStatus === "MATCHED"
                      ? "bg-emerald-100 text-emerald-800"
                      : row.reconciliationStatus === "PAYMENT_FIRST"
                        ? "bg-blue-100 text-blue-800"
                        : "bg-amber-100 text-amber-800";
                  const label =
                    row.reconciliationStatus === "MATCHED"
                      ? "Matched"
                      : row.reconciliationStatus === "PAYMENT_FIRST"
                        ? "Payment First · Waiting Physical Return"
                        : "Physical Return First · Waiting Payment";
                  return (
                    <tr key={row.orderId}>
                      <td className="px-5 py-3 font-semibold">{row.invoiceId}</td>
                      <td className="px-5 py-3">{row.outboundConsignmentId}</td>
                      <td className="px-5 py-3">
                        {row.paymentReturnIds.length ? row.paymentReturnIds.join(", ") : "Not received"}
                      </td>
                      <td className="px-5 py-3">
                        {row.physicalReturnIds.length ? row.physicalReturnIds.join(", ") : "Not scanned"}
                      </td>
                      <td className="px-5 py-3">
                        <span className={"rounded-full px-2.5 py-1 text-xs font-semibold " + tone}>
                          {label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard title={assumptionMode ? "Projected Revenue" : "Realized Revenue"} value={taka(grossRevenue)} note={String(delivered.length) + (assumptionMode ? " delivered incl. " + assumedSelected.length + " assumed" : " delivered order(s)") } tone="emerald" />
        <SummaryCard title="Product COGS" value={taka(productCogs)} note="Buying cost of delivered items" tone="rose" />
        <SummaryCard title="Total Operating Cost" value={taka(courierCost + adsApplied + salaryApplied + dailyApplied + officeApplied)} note="Courier + Ads + prorated Salary + monthly-prorated Costing" tone="amber" />
        <SummaryCard title={assumptionMode ? "Projected Profit / Loss" : "Net Profit / Loss"} value={taka(netProfit)} note={"Net margin " + netMargin.toFixed(2) + "%"} tone={netProfit >= 0 ? "emerald" : "rose"} />
      </section>

      <section className="rounded-3xl border bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex items-center gap-2">
          <CircleDollarSign className="h-5 w-5 text-slate-700" />
          <div>
            <h2 className="text-lg font-bold">{assumptionMode ? "Projected Profit / Loss Calculation" : "100% Profit / Loss Calculation"}</h2>
            <p className="text-sm text-slate-500">Every deducted component used in the final number.</p>
          </div>
        </div>
        <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2">
          <CalcLine label={assumptionMode ? "Verified + projected COD" : "Pathao COD collected / due"} value={codRevenue} positive />
          <CalcLine label="Customer advance already received" value={advanceRevenue} positive />
          <CalcLine label={assumptionMode ? "Total projected revenue" : "Total realized revenue"} value={grossRevenue} positive />
          <CalcLine label="OMS full order value incl. advance (reference)" value={billedRevenue} muted />
          <CalcLine label="Merchandise revenue inside collected amount" value={merchandiseRevenue} muted />
          <CalcLine label="Customer delivery charge inside revenue" value={customerDeliveryIncome} muted />
          <CalcLine label="Product buying cost / COGS" value={-productCogs} />
          <CalcLine label="Pathao base delivery fee (all finalized parcels)" value={-deliveryBaseCost} />
          <CalcLine label="Pathao COD fee" value={-codFeeCost} />
          <CalcLine label="Pathao delivered courier fee" value={-deliveryCost} />
          <CalcLine label="Pathao returned courier fee" value={-returnCost} />
          <CalcLine label="Ads cost applied (Meta + CSV)" value={-adsApplied} />
          <CalcLine label="Salary cost applied" value={-salaryApplied} />
          <CalcLine label="Daily Costing applied" value={-dailyApplied} />
          <CalcLine label="Office Daily Costing applied" value={-officeApplied} />
          <div className="border-t pt-3 lg:col-span-2">
            <div className="flex items-center justify-between gap-4 text-lg font-bold">
              <span>{assumptionMode ? "PROJECTED PROFIT / LOSS" : "NET PROFIT / LOSS"}</span>
              <span className={netProfit >= 0 ? "text-emerald-700" : "text-rose-700"}>{taka(netProfit)}</span>
            </div>
          </div>
        </div>
      </section>

      {warnings.length ? (
        <section className="rounded-3xl border border-amber-200 bg-amber-50 p-5 shadow-sm">
          <div className="flex items-center gap-2 font-bold text-amber-950">
            <AlertTriangle className="h-5 w-5" /> Data / Accounting Notes
          </div>
          <div className="mt-3 space-y-2 text-sm text-amber-900">
            {warnings.map((warning) => <p key={warning}>• {warning}</p>)}
          </div>
        </section>
      ) : null}

      <section className="grid gap-4 xl:grid-cols-3">
        <DetailCard
          icon={<Users className="h-5 w-5" />}
          title={"Salary · " + from + " → " + to}
          total={salaryApplied}
          periodTotal={salaryTotal}
          allocationShare={allocationShare}
          rows={salaryMonths.map((row) => ({
            label: row.month + " (" + row.used + "/" + row.days + " days)",
            value: row.amount,
          }))}
        />
        <DetailCard
          icon={<ReceiptText className="h-5 w-5" />}
          title="Daily Costing"
          total={dailyApplied}
          periodTotal={daily.included}
          allocationShare={allocationShare}
          rows={daily.categories.filter((row) => costIncluded(row.category)).slice(0, 6).map((row) => ({ label: row.category, value: row.amount }))}
          footnote={"Raw khoroch " + taka(daily.raw) + " · P&L included " + taka(daily.included) + " · Duplicate-protected/excluded " + taka(daily.excluded)}
        />
        <DetailCard
          icon={<Banknote className="h-5 w-5" />}
          title="Office Daily Costing"
          total={officeApplied}
          periodTotal={office.included}
          allocationShare={allocationShare}
          rows={office.categories.filter((row) => costIncluded(row.category)).slice(0, 6).map((row) => ({ label: row.category, value: row.amount }))}
          footnote={"Raw khoroch " + taka(office.raw) + " · P&L included " + taka(office.included) + " · Duplicate-protected/excluded " + taka(office.excluded)}
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-3xl border bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <Megaphone className="h-5 w-5" />
            <h2 className="text-lg font-bold">Ads Cost · Date Range</h2>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <MiniStat label="Period Ads Spend" value={taka(adsTotal)} />
            <MiniStat label="Applied to Current View" value={taka(adsApplied)} />
            <MiniStat label="Included Meta Sync" value={taka(metaAdsTotal)} />
            <MiniStat label="Included CSV Uploads" value={taka(csvAdsTotal)} />
          </div>
          <div className="mt-4 divide-y rounded-2xl border">
            {adsRows.slice(0, 8).map((row) => (
              <div key={row.key} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-800">{row.campaign}</p>
                  <p className="truncate text-xs text-slate-500">{row.account}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold">{taka(row.appliedAmount)}</p>
                  {row.appliedAmount !== row.periodAmount ? (
                    <p className="text-[11px] text-slate-400">
                      Period {taka(row.periodAmount)}
                    </p>
                  ) : null}
                </div>
              </div>
            ))}
            {!adsRows.length ? <p className="px-4 py-6 text-center text-sm text-slate-500">No ads spend in this date range.</p> : null}
          </div>
        </div>

        <div className="rounded-3xl border bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <Truck className="h-5 w-5" />
            <h2 className="text-lg font-bold">Pathao Courier Cost</h2>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <MiniStat label={assumptionMode ? "Delivered incl. assumed" : "Delivered Orders"} value={String(delivered.length)} />
            <MiniStat label="Returned Orders" value={String(returned.length)} />
            <MiniStat label="Base Delivery Fees · All Finalized" value={taka(deliveryBaseCost)} />
            <MiniStat label="COD Fees" value={taka(codFeeCost)} />
            <MiniStat label="Returned Parcel Courier Fees" value={taka(returnCost)} />
            <MiniStat
              label="Pathao Total Fees"
              value={taka(deliveryCost + returnCost)}
            />
          </div>
          <p className="mt-4 text-xs text-slate-500">
            {assumptionMode ? "Projected fees combine actual verified CSV fees and estimated OMS delivery charges for assumed deliveries. No additional COD fee is estimated." : "Only PAYMENT DONE parcels use Pathao payment-sheet Collected Amount, Delivery Fee, COD Fee and Total Fee. Webhook data is used only for parcel status tracking. Unverified parcels contribute Tk 0.00 to Pathao payment accounting until a settlement CSV is verified."}
          </p>
        </div>
      </section>

      {assumptionMode ? <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">Parent Code Performance below includes assumed delivered parcels. All figures are projections.</p> : null}
      <ProductPerformanceReport rows={productRows} />

      <section className="grid gap-4 xl:grid-cols-2">
        <OperationTable title="Source-wise Delivery Economics" rows={sourceRows} />
        <OperationTable title="Courier-wise Delivery Economics" rows={courierRows} />
      </section>

      <section className="rounded-3xl border bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold">Pathao Webhook Activity</h2>
        <p className="mt-1 text-sm text-slate-500">
          Latest verified event currently available for each parcel submitted to Pathao in the selected date range.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {topStatuses.map((row) => (
            <div key={row.name} className="rounded-2xl border bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">{displayEvent(row.name)}</p>
              <p className="mt-2 text-2xl font-bold">{row.count}</p>
            </div>
          ))}
          {!topStatuses.length ? <p className="text-sm text-slate-500">No verified Pathao outcome yet for invoices submitted in this date range.</p> : null}
        </div>
      </section>

      <section className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
        <strong>Accounting basis:</strong> the selected date range first chooses invoices by their
        Ready-to-Ship / Pathao-submitted business date. Revenue is recognized when those exact
        invoices have a latest verified full Delivered outcome, even if the delivery webhook arrived
        after the selected business date. Realized revenue equals Pathao
        COD/collected amount plus any customer advance already received.
        Partial Delivery is excluded until OMS can identify accepted items. Product Purchase cash-book
        entries are not deducted again because delivered product COGS already uses Product Master buying cost.
        Salary and Salary Advance cash-book categories are also excluded to prevent double counting the Salary module.
        Pathao payment-settlement CSV is the only source of truth for collected amount and courier fees. Webhooks are used only for parcel lifecycle/status tracking. {assumptionMode ? "This scenario separately includes projected OMS amounts for eligible unpaid parcels; these are not settlement accounting." : "Unverified parcels are excluded from settlement revenue and courier-fee accounting."}
        General Daily Costing and Office Daily Costing are treated as monthly operating overhead:
        each month's eligible total is divided by that month's calendar days and prorated to the selected date range.
      </section>
    </div>
  );
}

function SummaryCard({
  title,
  value,
  note,
  tone,
}: {
  title: string;
  value: string;
  note: string;
  tone: "emerald" | "rose" | "amber";
}) {
  const toneClass = tone === "emerald"
    ? "border-emerald-100 bg-emerald-50 text-emerald-900"
    : tone === "rose"
      ? "border-rose-100 bg-rose-50 text-rose-900"
      : "border-amber-100 bg-amber-50 text-amber-900";
  return (
    <div className={"rounded-3xl border p-5 shadow-sm " + toneClass}>
      <p className="text-sm font-medium opacity-75">{title}</p>
      <p className="mt-2 text-2xl font-bold">{value}</p>
      <p className="mt-2 text-xs opacity-70">{note}</p>
    </div>
  );
}

function CalcLine({
  label,
  value,
  positive,
  muted,
}: {
  label: string;
  value: number;
  positive?: boolean;
  muted?: boolean;
}) {
  return (
    <div className={"flex items-center justify-between gap-4 text-sm " + (muted ? "text-slate-400" : "text-slate-700")}>
      <span>{label}</span>
      <span className={"font-semibold " + (positive ? "text-emerald-700" : value < 0 ? "text-rose-700" : "")}>
        {value < 0 ? "- " + taka(Math.abs(value)) : taka(value)}
      </span>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border bg-slate-50 p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-bold">{value}</p>
    </div>
  );
}

function DetailCard({
  icon,
  title,
  total,
  periodTotal,
  allocationShare,
  rows,
  footnote,
}: {
  icon: ReactNode;
  title: string;
  total: number;
  periodTotal: number;
  allocationShare: number;
  rows: Array<{ label: string; value: number }>;
  footnote?: string;
}) {
  return (
    <div className="rounded-3xl border bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2">{icon}<h2 className="font-bold">{title}</h2></div>
      <p className="mt-3 text-2xl font-bold">{taka(total)}</p>
      {allocationShare < 0.9999 ? (
        <p className="mt-1 text-xs text-slate-500">
          Applied {(allocationShare * 100).toFixed(2)}% of period total {taka(periodTotal)}
        </p>
      ) : null}
      <div className="mt-4 divide-y rounded-2xl border">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
            <span className="truncate text-slate-600">{row.label}</span>
            <span className="shrink-0 font-semibold">{taka(row.value * allocationShare)}</span>
          </div>
        ))}
        {!rows.length ? <p className="px-3 py-5 text-center text-sm text-slate-500">No cost records.</p> : null}
      </div>
      {footnote ? <p className="mt-3 text-xs text-slate-500">{footnote}</p> : null}
    </div>
  );
}

function OperationTable({ title, rows }: { title: string; rows: OperationRow[] }) {
  return (
    <div className="rounded-3xl border bg-white p-5 shadow-sm">
      <h2 className="font-bold">{title}</h2>
      <div className="mt-4 overflow-x-auto rounded-2xl border">
        <table className="min-w-[700px] w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="px-3 py-3">Name</th>
              <th className="px-3 py-3 text-right">Delivered</th>
              <th className="px-3 py-3 text-right">Return</th>
              <th className="px-3 py-3 text-right">Revenue</th>
              <th className="px-3 py-3 text-right">COGS</th>
              <th className="px-3 py-3 text-right">Courier Cost</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t">
                <td className="px-3 py-3 font-semibold">{row.name}</td>
                <td className="px-3 py-3 text-right">{row.delivered}</td>
                <td className="px-3 py-3 text-right">{row.returned}</td>
                <td className="px-3 py-3 text-right">{taka(row.revenue)}</td>
                <td className="px-3 py-3 text-right">{taka(row.cogs)}</td>
                <td className="px-3 py-3 text-right">{taka(row.deliveryCost + row.returnCost)}</td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={6} className="px-3 py-7 text-center text-slate-500">No rows for this filter.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
