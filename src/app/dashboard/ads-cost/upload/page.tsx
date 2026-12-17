import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getBangladeshDateInputValue } from "@/lib/bangladesh-time";
import AdsCostUploadClient from "./upload-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export default async function AdsCostUploadPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");
  const { prisma } = await import("@/lib/prisma");
  const [parents, sources, accounts, uploads] = await Promise.all([
    prisma.productParent.findMany({ orderBy: { sku: "asc" }, select: { id: true, sku: true, name: true } }),
    prisma.orderSource.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, type: true } }),
    prisma.metaAdAccount.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, metaAccountId: true } }),
    prisma.adsCostUpload.findMany({ include: { items: { orderBy: [{ campaignName: "asc" }, { id: "asc" }] } }, orderBy: [{ uploadDate: "desc" }, { createdAt: "desc" }] }),
  ]);
  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-white p-5 shadow-sm sm:p-6">
        <h1 className="text-2xl font-bold text-slate-900">Upload Ads Cost</h1>
        <p className="mt-1 text-sm text-slate-500">Import daily Meta CSV reports, then map saved campaigns by reporting date. Costs flow to Profit Margin even before mapping.</p>
      </section>
      <AdsCostUploadClient parents={parents} sources={sources} accounts={accounts} uploads={uploads.map(u => ({
        id: u.id, uploadDate: getBangladeshDateInputValue(u.uploadDate), fileName: u.fileName,
        scopeKey: u.scopeKey, totalAmount: Number(u.totalAmount),
        items: u.items.map(i => ({ id: i.id, campaignName: i.campaignName, amountSpent: Number(i.amountSpent), productParentId: i.productParentId, sourceId: i.sourceId })),
      }))} />
    </div>
  );
}
