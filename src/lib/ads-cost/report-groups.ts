import { prisma } from "@/lib/prisma";

// Do not remove a shared group while any two CSV/Meta members remain.
export async function cleanupAdsReportGroup(groupId: string | null | undefined) {
  if (!groupId) return;
  await prisma.$transaction(async tx => {
    const [meta, csv] = await Promise.all([
      tx.metaCampaignMapping.findMany({ where: { reportGroupId: groupId }, select: { id: true } }),
      tx.adsCostItem.findMany({ where: { reportGroupId: groupId }, select: { id: true } }),
    ]);
    if (meta.length + csv.length > 1) return;
    await tx.metaCampaignReportGroup.deleteMany({ where: { id: groupId } });
    // ON DELETE SET NULL clears the remaining member's group reference.
  }, { isolationLevel: "Serializable" });
}
