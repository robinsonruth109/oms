// CSV campaign attribution is intentionally independent of ProductParent.merchantId.
export function csvCostMapping<T>(item: {
  productParentId: string | null;
  reportGroupId: string | null;
  mainMerchantId: string | null;
  partialMerchantId: string | null;
  partialAmountUsd: T;
}, sourceIds: readonly string[]) {
  if (!item.productParentId || !sourceIds.length) return null;
  return {
    productParentId: item.productParentId,
    reportGroupId: item.reportGroupId,
    merchantId: item.mainMerchantId,
    merchantAllocations: item.partialMerchantId && Number(item.partialAmountUsd) > 0
      ? [{ merchantId: item.partialMerchantId, amountUsd: item.partialAmountUsd }]
      : [],
    sources: sourceIds.map(sourceId => ({ sourceId })),
  };
}
