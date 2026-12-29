import test from "node:test";
import assert from "node:assert/strict";
import { csvCostMapping } from "../src/lib/ads-cost/csv-merchant-mapping.ts";

const base = {
  productParentId: "GF-71",
  reportGroupId: null,
  mainMerchantId: null,
  partialMerchantId: null,
  partialAmountUsd: 0,
  // Legacy product owner and campaign-name prefixes must not assign spend.
  productParent: { merchantId: "mitu" },
  campaignName: "Mitu-Code-GF-71",
};
test("OMS default ignores the legacy product owner", () => {
  assert.equal(csvCostMapping(base, ["web"]).merchantId, null);
});
test("explicit merchant and partial cost use saved campaign fields", () => {
  const mapping = csvCostMapping({ ...base, mainMerchantId: "other", partialMerchantId: "mitu", partialAmountUsd: 2.5, reportGroupId: "group" }, ["web", "page"]);
  assert.equal(mapping.merchantId, "other");
  assert.deepEqual(mapping.merchantAllocations, [{ merchantId: "mitu", amountUsd: 2.5 }]);
  assert.deepEqual(mapping.sources, [{ sourceId: "web" }, { sourceId: "page" }]);
  assert.equal(mapping.reportGroupId, "group");
});
test("incomplete or unmapped rows do not become merchant costs", () => {
  assert.equal(csvCostMapping({ ...base, mainMerchantId: "mitu" }, []), null);
  assert.equal(csvCostMapping({ ...base, productParentId: null }, ["web"]), null);
});
