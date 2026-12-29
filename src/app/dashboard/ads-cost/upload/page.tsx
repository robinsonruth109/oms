import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getBangladeshDateInputValue } from "@/lib/bangladesh-time";
import { csvSourceIds } from "@/lib/ads-cost/accounting";
import AdsCostUploadClient from "./upload-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export default async function AdsCostUploadPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");
  const { prisma } = await import("@/lib/prisma");
  const [parents, sources, accounts, merchants, uploads, metaMappings] = await Promise.all([
    prisma.productParent.findMany({ orderBy: { sku: "asc" }, select: { id: true, sku: true, name: true } }),
    prisma.orderSource.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, type: true } }),
    prisma.metaAdAccount.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, metaAccountId: true } }),
    prisma.merchant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.adsCostUpload.findMany({ include: { items: { include: { sources: true }, orderBy: [{ campaignName: "asc" }, { id: "asc" }] } }, orderBy: [{ uploadDate: "desc" }, { createdAt: "desc" }] }),
    prisma.metaCampaignMapping.findMany({ include: { sources: true, campaign: { include: { adAccount: { select: { name: true, currency: true } } } } }, orderBy: { campaign: { campaignName: "asc" } } }),
  ]);
  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-white p-5 shadow-sm sm:p-6">
        <h1 className="text-2xl font-bold text-slate-900">Upload Ads Cost</h1>
        <p className="mt-1 text-sm text-slate-500">Import daily CSV reports, map campaigns and connect existing ads. Costs flow to Profit Margin even before mapping.</p>
      </section>
      <AdsCostUploadClient parents={parents} sources={sources} accounts={accounts} merchants={merchants}
        metaTargets={metaMappings.filter(m=>m.campaign.adAccount.currency.toUpperCase()==="USD" && m.sources.length).map(m=>({
          id:m.campaignId, type:"META" as const, campaignName:m.campaign.campaignName, detail:m.campaign.adAccount.name, productParentId:m.productParentId, sourceIds:m.sources.map(s=>s.sourceId).sort(), reportGroupId:m.reportGroupId,
        }))}
        uploads={uploads.map(u => ({
        id: u.id, uploadDate: getBangladeshDateInputValue(u.uploadDate), fileName: u.fileName,
        scopeKey: u.scopeKey, totalAmount: Number(u.totalAmount),
        items: u.items.map(i => ({ id: i.id, campaignName: i.campaignName, amountSpent: Number(i.amountSpent), productParentId: i.productParentId, sourceIds: csvSourceIds(i), reportGroupId:i.reportGroupId, mainMerchantId:i.mainMerchantId, partialMerchantId:i.partialMerchantId, partialAmountUsd:Number(i.partialAmountUsd) })),
      }))} />
    </div>
  );
}
