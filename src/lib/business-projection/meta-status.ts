import { decryptSecret } from "@/lib/shop-settings-crypto";
import { metaGraphVersion } from "@/lib/meta-ads/client";

type StatusRow = { id: string; name?: string; campaign_id?: string; effective_status?: string; status?: string };
type GraphPage = { data?: StatusRow[]; paging?: { next?: string; cursors?: { after?: string } }; error?: unknown };
type Account = { metaAccountId: string; enabled: boolean; connection: { status: boolean; accessTokenEncrypted: string; accessTokenIv: string; accessTokenTag: string; tokenExpiresAt: Date | null } };
export type LiveCampaign = { id: string; name: string; status: string; activeAds: number };
export type LiveStatus = { ok: boolean; reason: string; campaigns: LiveCampaign[] };

export async function readCampaignStatus(account: Account): Promise<LiveStatus> {
  if (!account.enabled || !account.connection.status) return { ok: false, reason: "Account disabled or disconnected", campaigns: [] };
  if (account.connection.tokenExpiresAt && account.connection.tokenExpiresAt.getTime() <= Date.now()) return { ok: false, reason: "Meta token expired", campaigns: [] };
  try {
    const token = decryptSecret({ encrypted: account.connection.accessTokenEncrypted, iv: account.connection.accessTokenIv, tag: account.connection.accessTokenTag });
    const base = "https://graph.facebook.com/" + metaGraphVersion() + "/act_" + encodeURIComponent(account.metaAccountId);
    const signal = AbortSignal.timeout(12000);
    const headers = { Authorization: "Bearer " + token };
    async function readEdge(edge: string, fields: string) {
      const rows: StatusRow[] = [];
      let after = "";
      for (let page = 0; page < 30; page++) {
        const url = new URL(base + "/" + edge);
        url.searchParams.set("fields", fields);
        url.searchParams.set("limit", "200");
        if (after) url.searchParams.set("after", after);
        const response = await fetch(url, { cache: "no-store", headers, signal });
        const result = await response.json() as GraphPage;
        if (!response.ok || result.error || !Array.isArray(result.data)) throw Error("Meta status unavailable");
        rows.push(...result.data);
        if (!result.paging?.next) return rows;
        const cursor = result.paging.cursors?.after;
        if (!cursor || cursor === after) throw Error("Incomplete Meta pagination");
        after = cursor;
      }
      throw Error("Incomplete Meta pagination");
    }
    const accountUrl = new URL(base);
    accountUrl.searchParams.set("fields", "account_status");
    const [campaigns, ads, accountResponse] = await Promise.all([
      readEdge("campaigns", "id,name,status,effective_status"),
      readEdge("ads", "id,campaign_id,status,effective_status"),
      fetch(accountUrl, { cache: "no-store", headers, signal }),
    ]);
    const state = await accountResponse.json() as { account_status?: number; error?: unknown };
    if (!accountResponse.ok || state.error || typeof state.account_status !== "number") throw Error("Account status unavailable");
    const activeAds = new Map<string, number>();
    for (const ad of ads) if (ad.campaign_id && ad.effective_status === "ACTIVE" && ad.status === "ACTIVE") activeAds.set(ad.campaign_id, (activeAds.get(ad.campaign_id) || 0) + 1);
    return { ok: true, reason: "Live Meta status checked", campaigns: campaigns.map(c => ({
      id: c.id, name: c.name || c.id,
      status: state.account_status !== 1 ? "ACCOUNT_INACTIVE" : c.effective_status === "ACTIVE" && c.status !== "ACTIVE" ? "UNKNOWN" : c.effective_status || "UNKNOWN",
      activeAds: activeAds.get(c.id) || 0,
    })) };
  } catch {
    return { ok: false, reason: "Live Meta check failed or was incomplete; reconnect/check permissions", campaigns: [] };
  }
}
