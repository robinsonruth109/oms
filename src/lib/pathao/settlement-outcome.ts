export type PathaoOutcome = "DELIVERED" | "RETURNED" | "PARTIAL" | "CANCELLED" | null;

type SettlementStatus = {
  orderStatus?: string | null;
  paymentStatus?: string | null;
  orderType?: string | null;
};

function normalized(value: string | null | undefined) {
  return String(value || "").toLowerCase().replace(/[_.-]+/g, " ").replace(/\s+/g, " ").trim();
}

// Do not confuse "assigned for delivery", "out for delivery" or
// "payment done" with confirmed delivery.
export function pathaoLifecycleOutcome(value: string | null | undefined): PathaoOutcome {
  const status = normalized(value).replace(/^order /, "");
  if (!status) return null;
  if (/\bpartial\b/.test(status)) return "PARTIAL";
  if (/\b(return|returned|returning)\b/.test(status)) return "RETURNED";
  if (/\b(cancel|cancelled|canceled|cancellation)\b/.test(status)) return "CANCELLED";
  if (/\b(not delivered|undelivered|failed|pending|attempt|scheduled|assigned|in transit)\b/.test(status)) return null;
  if (/\bdelivered\b/.test(status) || /^(delivery completed|delivery successful|successful delivery)$/.test(status)) return "DELIVERED";
  return null;
}

export function resolvePathaoSettlementOutcome(
  rows: readonly SettlementStatus[],
  lifecycle: PathaoOutcome,
): PathaoOutcome {
  const outcomes = new Set<PathaoOutcome>();
  outcomes.add(lifecycle);
  for (const row of rows) {
    const order = pathaoLifecycleOutcome(row.orderStatus);
    const type = pathaoLifecycleOutcome(row.orderType);
    const payment = pathaoLifecycleOutcome(row.paymentStatus);
    // Return consignments may be described as delivered to the merchant.
    // Payment status alone never proves a normal parcel was delivered.
    if (type === "RETURNED" || payment === "RETURNED") outcomes.add("RETURNED");
    if (type === "PARTIAL" || payment === "PARTIAL") outcomes.add("PARTIAL");
    outcomes.add(order);
  }
  // Never countermand known return/partial/cancellation evidence with a
  // full-delivery payment row; no item-level partial-delivery estimates.
  if (outcomes.has("RETURNED")) return "RETURNED";
  if (outcomes.has("PARTIAL")) return "PARTIAL";
  if (outcomes.has("CANCELLED")) return "CANCELLED";
  if (outcomes.has("DELIVERED")) return "DELIVERED";
  return null;
}
