"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { ChevronDown, Search } from "lucide-react";
import { splitMetaSyncRange } from "@/lib/meta-ads/sync-range";

const syncNoticeKey = "oms-meta-sync-notice";

import {
  connectMetaCampaignToExisting,
  disconnectMetaCampaignReportGroup,
  disconnectMetaConnection,
  saveMetaCampaignMappings,
  syncMetaAdsNow,
  toggleMetaAdAccount,
} from "./actions";

type Parent = {
  id: string;
  sku: string;
  name: string;
  merchantId: string | null;
};
type Source = { id: string; name: string; type: string };
type Merchant = { id: string; name: string };

type Connection = {
  id: string;
  metaUserName: string | null;
  metaUserId: string;
  status: boolean;
  tokenExpiresAt: string | null;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncMessage: string | null;
  accounts: {
    id: string;
    metaAccountId: string;
    name: string;
    currency: string;
    timezoneName: string | null;
    enabled: boolean;
    lastSyncAt: string | null;
    lastSyncStatus: string | null;
    lastSyncMessage: string | null;
  }[];
};

type Campaign = {
  id: string;
  metaCampaignId: string;
  campaignName: string;
  account: {
    id: string;
    metaAccountId: string;
    name: string;
    currency: string;
  };
  spend: number;
  mapping: {
    productParentId: string;
    merchantId: string | null;
    productParent: { sku: string; name: string };
    sourceIds: string[];
    sources: { id: string; name: string }[];
    partialMerchant: {
      merchantId: string;
      merchantName: string;
      amountUsd: number;
    } | null;
    reportGroupId: string | null;
    linkedCampaigns: { id: string; campaignName: string }[];
  } | null;
};

type ConnectionFilter = "ALL" | "CONNECTED" | "NOT_CONNECTED";

const connectionFilterStorageKey = "oms:ads-cost:connection-filter";

type Draft = {
  productParentId: string;
  merchantId: string;
  sourceIds: string[];
  partialMerchantId: string;
  partialAmountUsd: string;
};

function formatDateTime(value: string | null) {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function amount(value: number, currency: string) {
  const code = currency || "USD";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(value || 0);
  } catch {
    return code + " " + Number(value || 0).toFixed(2);
  }
}


function normalizeParentSearch(value: string) {
  return String(value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeParentSearchLoose(value: string) {
  return normalizeParentSearch(value).replace(/[^a-z0-9]/g, "");
}

function filterParents(parents: Parent[], rawQuery: string) {
  const q = normalizeParentSearch(rawQuery);
  const qLoose = normalizeParentSearchLoose(rawQuery);

  if (!q && !qLoose) {
    return parents.slice(0, 20);
  }

  const startsWithMatches: Parent[] = [];
  const containsMatches: Parent[] = [];

  for (const parent of parents) {
    const sku = normalizeParentSearch(parent.sku);
    const name = normalizeParentSearch(parent.name);
    const skuLoose = normalizeParentSearchLoose(parent.sku);
    const nameLoose = normalizeParentSearchLoose(parent.name);

    const starts =
      (q && (sku.startsWith(q) || name.startsWith(q))) ||
      (qLoose &&
        (skuLoose.startsWith(qLoose) || nameLoose.startsWith(qLoose)));

    const contains =
      (q && (sku.includes(q) || name.includes(q))) ||
      (qLoose &&
        (skuLoose.includes(qLoose) || nameLoose.includes(qLoose)));

    if (starts) {
      startsWithMatches.push(parent);
    } else if (contains) {
      containsMatches.push(parent);
    }
  }

  return [...startsWithMatches, ...containsMatches].slice(0, 20);
}

function SearchableParentPicker({
  parents,
  value,
  onChange,
}: {
  parents: Parent[];
  value: string;
  onChange: (parentId: string) => void;
}) {
  const selectedParent = parents.find((parent) => parent.id === value) || null;
  const selectedLabel = selectedParent
    ? selectedParent.sku + " - " + selectedParent.name
    : "";

  const [query, setQuery] = useState(selectedLabel);
  const [open, setOpen] = useState(false);

  const filteredParents = useMemo(
    () => filterParents(parents, query === selectedLabel ? "" : query),
    [parents, query, selectedLabel]
  );

  function handleSearch(nextQuery: string) {
    setQuery(nextQuery);
    setOpen(true);

    if (value && nextQuery !== selectedLabel) {
      onChange("");
    }
  }

  function selectParent(parent: Parent) {
    onChange(parent.id);
    setQuery(parent.sku + " - " + parent.name);
    setOpen(false);
  }

  return (
    <div className="min-w-0 w-full lg:w-72">
      <div className="flex items-center rounded-xl border bg-white px-3">
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          type="text"
          value={query}
          onFocus={(event) => {
            setOpen(true);
            event.currentTarget.select();
          }}
          onBlur={() => setOpen(false)}
          onChange={(event) => handleSearch(event.target.value)}
          placeholder="Search parent SKU or product name"
          className="min-w-0 w-full px-2 py-2 text-base outline-none lg:text-sm"
        />
      </div>

      {open ? (
        <div
          className="mt-2 max-h-56 overflow-y-auto rounded-2xl border bg-slate-50 shadow-sm"
          onMouseDown={(event) => event.preventDefault()}
        >
          {filteredParents.map((parent) => (
            <button
              key={parent.id}
              type="button"
              onClick={() => selectParent(parent)}
              className={
                "flex w-full flex-col items-start border-b px-4 py-3 text-left last:border-b-0 hover:bg-slate-100 " +
                (parent.id === value ? "bg-slate-100" : "")
              }
            >
              <span className="text-sm font-semibold text-slate-900">
                {parent.sku}
              </span>
              <span className="text-xs text-slate-500">{parent.name}</span>
            </button>
          ))}

          {!filteredParents.length ? (
            <div className="px-4 py-3 text-sm text-slate-500">
              No Product Parent found.
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}


function sameMapping(a: Campaign, b: Campaign) {
  if (!a.mapping || !b.mapping) return false;
  if (a.mapping.productParentId !== b.mapping.productParentId) return false;
  if ((a.mapping.merchantId || "") !== (b.mapping.merchantId || "")) return false;

  const aSources = [...a.mapping.sourceIds].sort();
  const bSources = [...b.mapping.sourceIds].sort();

  return (
    aSources.length === bSources.length &&
    aSources.every((sourceId, index) => sourceId === bSources[index])
  );
}

function CampaignConnectionPicker({
  campaign,
  campaigns,
  pending,
  onConnect,
  onDisconnect,
}: {
  campaign: Campaign;
  campaigns: Campaign[];
  pending: boolean;
  onConnect: (campaignId: string, targetCampaignId: string) => void;
  onDisconnect: (campaignId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [groupOpen, setGroupOpen] = useState(false);

  const candidates = useMemo(() => {
    const q = query.toLowerCase().trim();

    return campaigns
      .filter(
        (candidate) =>
          candidate.id !== campaign.id &&
          sameMapping(campaign, candidate)
      )
      .filter(
        (candidate) =>
          !q ||
          candidate.campaignName.toLowerCase().includes(q) ||
          candidate.account.name.toLowerCase().includes(q) ||
          candidate.metaCampaignId.toLowerCase().includes(q)
      )
      ;
  }, [campaign, campaigns, query]);

  if (!campaign.mapping) {
    return (
      <div className="w-full min-w-0 rounded-xl border border-dashed p-3 text-xs text-slate-500 lg:w-72">
        Map Product Parent and Source first, then update mappings before connecting campaigns.
      </div>
    );
  }

  if (campaign.mapping.reportGroupId) {
    const connectedCount = campaign.mapping.linkedCampaigns.length;
    return (
      <div className="w-full min-w-0 rounded-xl border bg-emerald-50 p-3 lg:w-72">
        <button
          type="button"
          onClick={() => setGroupOpen((current) => !current)}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <span>
            <span className="block text-xs font-semibold text-emerald-800">
              Connected campaign group
            </span>
            <span className="mt-0.5 block text-[11px] text-emerald-700">
              {connectedCount} connected campaign{connectedCount === 1 ? "" : "s"}
            </span>
          </span>
          <span className="text-xs font-bold text-emerald-800">
            {groupOpen ? "Hide" : "View all"}
          </span>
        </button>

        {groupOpen ? (
          <>
            <div className="mt-3 max-h-52 space-y-1 overflow-y-auto border-t border-emerald-200 pt-3">
              {campaign.mapping.linkedCampaigns.map((linked) => (
                <p key={linked.id} className="text-xs text-emerald-700">
                  • {linked.campaignName}
                </p>
              ))}
            </div>
            <button
              type="button"
              disabled={pending}
              onClick={() => onDisconnect(campaign.id)}
              className="mt-3 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 disabled:opacity-50"
            >
              Disconnect from group
            </button>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div className="min-w-0 w-full lg:w-72">
      <div className="rounded-xl border bg-white px-3">
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search existing mapped campaign..."
          className="min-w-0 w-full py-2 text-base outline-none lg:text-sm"
        />
      </div>

      {query ? (
        <div className="mt-2 max-h-44 overflow-y-auto rounded-xl border bg-white shadow-sm">
          {candidates.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              disabled={pending}
              onClick={() => {
                setQuery("");
                onConnect(campaign.id, candidate.id);
              }}
              className="block w-full border-b px-3 py-2 text-left last:border-b-0 hover:bg-slate-50 disabled:opacity-50"
            >
              <p className="text-xs font-semibold text-slate-900">
                {candidate.campaignName}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {candidate.account.name}
              </p>
            </button>
          ))}

          {!candidates.length ? (
            <div className="px-3 py-3 text-xs text-slate-500">
              No mapped campaign with the same Product Parent + Sources.
            </div>
          ) : null}
        </div>
      ) : (
        <p className="mt-1 text-[11px] text-slate-400">
          Connect campaigns only when they share the same Product Parent and Sources.
        </p>
      )}
    </div>
  );
}

export default function AdsCostSyncClient({
  configured,
  from,
  to,
  selectedAccountId,
  flash,
  parents,
  sources,
  merchants,
  connections,
  campaigns,
  summary,
  syncRuns,
}: {
  configured: boolean;
  from: string;
  to: string;
  selectedAccountId: string;
  flash: { connected: boolean; accounts: number; error: string };
  parents: Parent[];
  sources: Source[];
  merchants: Merchant[];
  connections: Connection[];
  campaigns: Campaign[];
  summary: {
    totalAccounts: number;
    enabledAccounts: number;
    campaigns: number;
    mapped: number;
    unmapped: number;
    spends: { currency: string; amount: number }[];
  };
  syncRuns: {
    id: string;
    accountName: string;
    metaAccountId: string | null;
    mode: string;
    fromDate: string;
    toDate: string;
    status: string;
    campaignsSeen: number;
    rowsSynced: number;
    message: string | null;
    startedAt: string;
    finishedAt: string | null;
  }[];
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState(
    flash.error
      ? flash.error
      : flash.connected
        ? "Meta connected. " + flash.accounts + " ad account(s) discovered."
        : ""
  );
  const [syncProgress, setSyncProgress] = useState("");
  useEffect(() => {
    try {
      const notice = window.sessionStorage.getItem(syncNoticeKey);
      if (notice) {
        window.sessionStorage.removeItem(syncNoticeKey);
        setMessage(notice);
      }
    } catch { /* Browser storage is optional. */ }
  }, []);
  const [syncFrom, setSyncFrom] = useState(from);
  const [syncTo, setSyncTo] = useState(to);
  const [syncAccountId, setSyncAccountId] = useState(selectedAccountId);
  const [filter, setFilter] = useState<"ALL" | "MAPPED" | "UNMAPPED">("ALL");
  const [search, setSearch] = useState("");
  const [expandedCampaign, setExpandedCampaign] = useState<string | null>(null);
  const [connectionFilter, setConnectionFilter] = useState<ConnectionFilter>("ALL");

  // Keep this independent filter selected after the existing connect/disconnect reload.
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(connectionFilterStorageKey);
      if (saved === "CONNECTED" || saved === "NOT_CONNECTED" || saved === "ALL") {
        setConnectionFilter(saved);
      }
    } catch {
      // Filtering still works when browser storage is unavailable.
    }
  }, []);

  function changeConnectionFilter(value: ConnectionFilter) {
    setConnectionFilter(value);
    try {
      window.sessionStorage.setItem(connectionFilterStorageKey, value);
    } catch {
      // Browser storage is optional.
    }
  }

  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(
      campaigns.map((campaign) => [
        campaign.id,
        {
          productParentId: campaign.mapping?.productParentId || "",
          merchantId: campaign.mapping?.merchantId || "",
          sourceIds: campaign.mapping?.sourceIds || [],
          partialMerchantId: campaign.mapping?.partialMerchant?.merchantId || "",
          partialAmountUsd: campaign.mapping?.partialMerchant
            ? String(campaign.mapping.partialMerchant.amountUsd)
            : "",
        },
      ])
    )
  );

  const accounts = useMemo(
    () => connections.flatMap((connection) => connection.accounts),
    [connections]
  );

  const visibleCampaigns = useMemo(() => {
    const q = search.toLowerCase().trim();
    return campaigns.filter((campaign) => {
      if (filter === "MAPPED" && !campaign.mapping) return false;
      if (filter === "UNMAPPED" && campaign.mapping) return false;
      const connected = Boolean(campaign.mapping?.reportGroupId);
      if (connectionFilter === "CONNECTED" && !connected) return false;
      if (connectionFilter === "NOT_CONNECTED" && connected) return false;
      if (
        q &&
        !(
          campaign.campaignName.toLowerCase().includes(q) ||
          campaign.metaCampaignId.toLowerCase().includes(q) ||
          campaign.account.name.toLowerCase().includes(q) ||
          campaign.account.metaAccountId.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [campaigns, filter, connectionFilter, search]);

  function patchDraft(campaignId: string, patch: Partial<Draft>) {
    setDrafts((current) => ({
      ...current,
      [campaignId]: {
        ...(current[campaignId] || {
          productParentId: "",
          merchantId: "",
          sourceIds: [],
          partialMerchantId: "",
          partialAmountUsd: "",
        }),
        ...patch,
      },
    }));
  }

  const dirtyMappings = useMemo(() => {
    function normalizeIds(values: string[]) {
      return [...new Set(values)].sort();
    }

    return campaigns
      .map((campaign) => {
        const draft = drafts[campaign.id] || {
          productParentId: "",
          merchantId: "",
          sourceIds: [],
          partialMerchantId: "",
          partialAmountUsd: "",
        };
        const originalParentId = campaign.mapping?.productParentId || "";
        const originalMerchantId = campaign.mapping?.merchantId || "";
        const originalSourceIds = normalizeIds(campaign.mapping?.sourceIds || []);
        const draftSourceIds = normalizeIds(draft.sourceIds || []);
        const originalPartialMerchantId =
          campaign.mapping?.partialMerchant?.merchantId || "";
        const originalPartialAmount = Number(
          campaign.mapping?.partialMerchant?.amountUsd || 0
        );
        const draftPartialAmount = Number(draft.partialAmountUsd || 0);

        const parentChanged = draft.productParentId !== originalParentId;
        const merchantChanged = draft.merchantId !== originalMerchantId;
        const sourcesChanged =
          originalSourceIds.length !== draftSourceIds.length ||
          originalSourceIds.some((id, index) => id !== draftSourceIds[index]);
        const partialMerchantChanged =
          draft.partialMerchantId !== originalPartialMerchantId;
        const partialAmountChanged =
          Math.abs(draftPartialAmount - originalPartialAmount) > 0.005;

        return {
          campaignId: campaign.id,
          productParentId: draft.productParentId,
          merchantId: draft.merchantId,
          sourceIds: draftSourceIds,
          partialMerchantId: draft.partialMerchantId,
          partialAmountUsd: draftPartialAmount,
          changed:
            parentChanged ||
            merchantChanged ||
            sourcesChanged ||
            partialMerchantChanged ||
            partialAmountChanged,
        };
      })
      .filter((row) => row.changed);
  }, [campaigns, drafts]);

  const invalidDirtyMappings = useMemo(
    () =>
      dirtyMappings.filter((row) => {
        const removing = !row.productParentId && row.sourceIds.length === 0;
        return !removing && (!row.productParentId || !row.sourceIds.length);
      }),
    [dirtyMappings]
  );

  function handleSaveAllMappings() {
    if (!dirtyMappings.length) {
      setMessage("No mapping changes to update.");
      return;
    }

    if (invalidDirtyMappings.length) {
      setMessage(
        invalidDirtyMappings.length +
          " changed campaign(s) need both a Product Parent and at least one Source."
      );
      return;
    }

    setMessage("");
    startTransition(async () => {
      const result = await saveMetaCampaignMappings({
        fromDate: from,
        toDate: to,
        mappings: dirtyMappings.map((row) => ({
          campaignId: row.campaignId,
          productParentId: row.productParentId,
          merchantId: row.merchantId || undefined,
          sourceIds: row.sourceIds,
          partialMerchantId: row.partialMerchantId || undefined,
          partialAmountUsd: row.partialAmountUsd,
        })),
      });
      setMessage(result.message);
      if (result.success) window.location.reload();
    });
  }

  function handleConnectCampaign(
    campaignId: string,
    targetCampaignId: string
  ) {
    setMessage("");
    startTransition(async () => {
      const result = await connectMetaCampaignToExisting({
        campaignId,
        targetCampaignId,
      });
      setMessage(result.message);
      if (result.success) window.location.reload();
    });
  }

  function handleDisconnectCampaign(campaignId: string) {
    setMessage("");
    startTransition(async () => {
      const result = await disconnectMetaCampaignReportGroup(campaignId);
      setMessage(result.message);
      if (result.success) window.location.reload();
    });
  }

  function handleSync() {
    setMessage("");
    let windows: ReturnType<typeof splitMetaSyncRange>;
    try {
      windows = splitMetaSyncRange(syncFrom, syncTo);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invalid date range.");
      return;
    }
    startTransition(async () => {
      let completed = 0;
      const notices: string[] = [];
      for (const range of windows) {
        setSyncProgress("Syncing " + (completed + 1) + "/" + windows.length +
          " (" + range.fromDate + " to " + range.toDate + ")...");
        try {
          const result = await syncMetaAdsNow({
            accountId: syncAccountId || undefined,
            ...range,
          });
          if (!result.success) {
            notices.push(range.fromDate + " to " + range.toDate + ": " + result.message);
            break;
          }
          completed++;
          if (windows.length === 1 || result.message.includes("no valid rows")) {
            notices.push(range.fromDate + " to " + range.toDate + ": " + result.message);
          }
        } catch {
          notices.push(range.fromDate + " to " + range.toDate + ": Request failed; retry this period.");
          break;
        }
      }
      const summary = completed + "/" + windows.length + " date window(s) completed. " +
        "Saved historical spend is retained. " +
        (completed < windows.length ? "Retry the failed or remaining dates. " : "") +
        notices.join(" | ");
      setSyncProgress("");
      setMessage(summary);
      try { window.sessionStorage.setItem(syncNoticeKey, summary); } catch { /* optional */ }
      window.location.assign(
        "/dashboard/ads-cost/sync?from=" +
          encodeURIComponent(syncFrom) +
          "&to=" +
          encodeURIComponent(syncTo) +
          (syncAccountId ? "&accountId=" + encodeURIComponent(syncAccountId) : "")
      );
    });
  }

  function handleToggle(accountId: string, enabled: boolean) {
    startTransition(async () => {
      const result = await toggleMetaAdAccount(accountId, enabled);
      setMessage(result.message);
      if (result.success) window.location.reload();
    });
  }

  function handleDisconnect(connectionId: string) {
    if (!window.confirm("Disconnect this Meta login? Historical spend and mappings will remain.")) {
      return;
    }
    startTransition(async () => {
      const result = await disconnectMetaConnection(connectionId);
      setMessage(result.message);
      if (result.success) window.location.reload();
    });
  }

  return (
    <div className="space-y-6">
      {!configured ? (
        <section className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="font-semibold">Meta app configuration is required.</p>
          <p className="mt-1">
            Add META_ADS_APP_ID and META_ADS_APP_SECRET in Railway, then add this callback URL in your Meta app:
            <span className="ml-1 font-mono">/api/meta-ads/callback</span>
          </p>
        </section>
      ) : null}

      {message ? (
        <section className="rounded-2xl border bg-white px-4 py-3 text-sm text-slate-700 shadow-sm">
          {message}
        </section>
      ) : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Summary title="Ad Accounts" value={String(summary.totalAccounts)} />
        <Summary title="Enabled" value={String(summary.enabledAccounts)} />
        <Summary title="Campaigns" value={String(summary.campaigns)} />
        <Summary title="Mapped" value={String(summary.mapped)} />
        <Summary title="Unmapped" value={String(summary.unmapped)} />
        <Summary
          title="Spend"
          value={
            summary.spends.length
              ? summary.spends.map((item) => amount(item.amount, item.currency)).join(" + ")
              : "0"
          }
        />
      </section>

      <section className="rounded-3xl border bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Meta Connections</h2>
            <p className="mt-1 text-sm text-slate-500">
              Multiple Meta logins and multiple ad accounts are supported.
            </p>
          </div>
          <a
            href={configured ? "/api/meta-ads/connect" : "#"}
            className={
              "rounded-xl px-4 py-2.5 text-sm font-semibold " +
              (configured
                ? "bg-blue-600 text-white hover:bg-blue-700"
                : "cursor-not-allowed bg-slate-200 text-slate-500")
            }
            onClick={(event) => {
              if (!configured) event.preventDefault();
            }}
          >
            Connect Facebook / Meta
          </a>
        </div>

        <div className="mt-5 space-y-4">
          {connections.map((connection) => (
            <div key={connection.id} className="rounded-2xl border p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-900">
                    {connection.metaUserName || "Meta User"}
                  </p>
                  <p className="text-xs text-slate-500">
                    Meta User ID: {connection.metaUserId}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Saved token expiry: {formatDateTime(connection.tokenExpiresAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                {configured ? <a href="/api/meta-ads/connect?reauthorize=1" className="rounded-xl border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-700">Reconnect Meta</a> : null}
                <button
                  type="button"
                  disabled={pending || !connection.status}
                  onClick={() => handleDisconnect(connection.id)}
                  className="rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 disabled:opacity-50"
                >
                  {connection.status ? "Disconnect" : "Disconnected"}
                </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 lg:grid-cols-2">
                {connection.accounts.map((account) => (
                  <div key={account.id} className="rounded-xl bg-slate-50 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-slate-900">{account.name}</p>
                        <p className="text-xs text-slate-500">
                          {account.metaAccountId} · {account.currency}
                          {account.timezoneName ? " · " + account.timezoneName : ""}
                        </p>
                      </div>
                      <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                        <input
                          type="checkbox"
                          checked={account.enabled}
                          disabled={pending || !connection.status}
                          onChange={(event) =>
                            handleToggle(account.id, event.target.checked)
                          }
                        />
                        Sync
                      </label>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Last sync: {formatDateTime(account.lastSyncAt)}
                    </p>
                    {account.lastSyncStatus ? (
                      <p className="mt-1 text-xs text-slate-500">
                        {account.lastSyncStatus}
                        {account.lastSyncMessage ? " · " + account.lastSyncMessage : ""}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ))}

          {!connections.length ? (
            <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-slate-500">
              No Meta connection yet.
            </div>
          ) : null}
        </div>
      </section>

      <section className="rounded-3xl border bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Sync Spend</h2>
        <p className="mt-1 text-sm text-slate-500">
          Automatic sync runs after 2:00 AM Bangladesh time and re-syncs the last 3 completed days. Select any historical date range for manual sync; ranges longer than 31 days are processed in batches.
        </p>

        <div className="mt-4 grid gap-3 md:grid-cols-4">
          <Field label="From">
            <input
              type="date"
              disabled={pending}
              value={syncFrom}
              onChange={(event) => setSyncFrom(event.target.value)}
              className="w-full rounded-xl border px-3 py-2.5 text-sm"
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              disabled={pending}
              value={syncTo}
              onChange={(event) => setSyncTo(event.target.value)}
              className="w-full rounded-xl border px-3 py-2.5 text-sm"
            />
          </Field>
          <Field label="Ad Account">
            <select
              disabled={pending}
              value={syncAccountId}
              onChange={(event) => setSyncAccountId(event.target.value)}
              className="w-full rounded-xl border px-3 py-2.5 text-sm"
            >
              <option value="">All enabled accounts</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.metaAccountId})
                </option>
              ))}
            </select>
          </Field>
          <div className="flex items-end">
            <button
              type="button"
              disabled={pending || !configured || !accounts.length}
              onClick={handleSync}
              className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {syncProgress ? "Syncing..." : pending ? "Working..." : "Sync Now"}
            </button>
          </div>
        </div>

        <p className="mt-3 text-sm text-slate-600">Saved spend stays in OMS even if a campaign is deleted or unavailable in Meta. Keep this page open while historical batches sync.</p>
        {syncProgress ? <p role="status" className="mt-2 text-sm font-medium text-slate-800">{syncProgress}</p> : null}

        <form className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <input type="hidden" name="from" value={syncFrom} />
          <input type="hidden" name="to" value={syncTo} />
          {syncAccountId ? (
            <input type="hidden" name="accountId" value={syncAccountId} />
          ) : null}
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg border px-3 py-1.5 font-medium text-slate-700 disabled:opacity-50"
          >
            Apply dates to campaign spend
          </button>
          <span>
            Campaign spend below is currently {from} to {to}.
          </span>
        </form>
      </section>

      <section className="min-w-0 rounded-3xl border bg-white shadow-sm">
        <div className="border-b p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="campaign-mapping-heading" className="text-lg font-semibold text-slate-900">Campaign Mapping</h2>
              <p className="mt-1 text-sm text-slate-500">
                Map as many campaigns as you need, then save all changed mappings together from the button at the bottom.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["ALL", "UNMAPPED", "MAPPED"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  className={
                    "rounded-lg px-3 py-2 text-xs font-semibold " +
                    (filter === value
                      ? "bg-slate-900 text-white"
                      : "border bg-white text-slate-700")
                  }
                >
                  {value === "ALL" ? "All" : value === "MAPPED" ? "Mapped" : "Unmapped"}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search campaign or ad account..."
              className="w-full max-w-xl rounded-xl border px-3 py-2.5 text-sm"
            />
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-500">Connect Existing Ad</p>
              <div role="group" aria-label="Campaign connection status" className="flex flex-wrap gap-2">
                {([
                  ["ALL", "All"],
                  ["CONNECTED", "Connected Ads"],
                  ["NOT_CONNECTED", "Not Connected"],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={connectionFilter === value}
                    onClick={() => changeConnectionFilter(value)}
                    className={
                      "rounded-lg px-3 py-2 text-xs font-semibold " +
                      (connectionFilter === value
                        ? "bg-slate-900 text-white"
                        : "border bg-white text-slate-700 hover:bg-slate-50")
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Showing {visibleCampaigns.length} of {campaigns.length} campaigns.
            Select Mapped + Not Connected to find mapped ads that still need connecting.
          </p>
        </div>

        <div
          role="region"
          aria-labelledby="campaign-mapping-heading"
          tabIndex={0}
          className="max-h-[70vh] overflow-y-auto overflow-x-hidden overscroll-contain scroll-pt-12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-400 lg:overflow-auto"
        >
          <table className="block w-full min-w-0 lg:table lg:min-w-[1560px]">
            <thead className="hidden bg-slate-50 shadow-sm lg:sticky lg:top-0 lg:z-20 lg:table-header-group">
              <tr className="border-b">
                <th scope="col" className="sticky left-0 z-30 w-64 min-w-56 border-r bg-slate-50 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Ad Account / Campaign
                </th>
                <Th>Spend</Th>
                <Th>Product Parent</Th>
                <Th>Merchant</Th>
                <Th>Sources (multiple)</Th>
                <Th>Connect Existing Ad</Th>
              </tr>
            </thead>
            <tbody className="block space-y-3 bg-slate-50/70 p-2 sm:p-3 lg:table-row-group lg:space-y-0 lg:bg-white lg:p-0">
              {visibleCampaigns.map((campaign) => {
                const draft = drafts[campaign.id] || {
                  productParentId: "",
                  merchantId: "",
                  sourceIds: [],
                  partialMerchantId: "",
                  partialAmountUsd: "",
                };
                const partialAmount = Math.max(
                  0,
                  Number(draft.partialAmountUsd || 0)
                );
                const mainRemainder = Math.max(
                  0,
                  Number(campaign.spend || 0) - partialAmount
                );

                const expanded = expandedCampaign === campaign.id;
                const mobileField = (expanded ? "block " : "hidden ") + "min-w-0 px-4 pb-4 lg:table-cell lg:px-4 lg:py-4";
                const changed = dirtyMappings.some((row) => row.campaignId === campaign.id);
                return (
                  <tr key={campaign.id} className="block min-w-0 rounded-2xl border bg-white shadow-sm lg:table-row lg:rounded-none lg:border-x-0 lg:border-t-0 lg:shadow-none lg:last:border-b-0 align-top">
                    <td className="block min-w-0 px-4 py-4 text-sm lg:table-cell lg:sticky lg:left-0 lg:z-10 lg:w-64 lg:min-w-56 lg:border-r lg:bg-white">
                      <div className="w-full min-w-0 whitespace-normal break-words lg:w-56">
                        <p className="font-semibold text-slate-900">{campaign.campaignName}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {campaign.account.name} · {campaign.account.metaAccountId}
                        </p>
                        <p className="mt-1 break-all text-[11px] text-slate-400">
                          Campaign ID: {campaign.metaCampaignId}
                        </p>
                      </div>
                      <div className="mt-3 lg:hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                          <div>
                            <p className="text-xs text-slate-500">Spend</p>
                            <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">{amount(campaign.spend, campaign.account.currency)}</p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <span className={"rounded-full px-2 py-1 text-xs font-medium " + (campaign.mapping ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>{campaign.mapping ? "Mapped" : "Unmapped"}</span>
                            <span className={"rounded-full px-2 py-1 text-xs font-medium " + (campaign.mapping?.reportGroupId ? "bg-blue-50 text-blue-800" : "bg-slate-100 text-slate-600")}>{campaign.mapping?.reportGroupId ? "Connected" : "Not connected"}</span>
                            {changed ? <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">Unsaved</span> : null}
                          </div>
                        </div>
                        <button type="button" aria-expanded={expanded} onClick={() => setExpandedCampaign(expanded ? null : campaign.id)} className="mt-3 flex min-h-11 w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-800">
                          {expanded ? "Hide mapping" : "Edit mapping"}
                          <ChevronDown className={"h-4 w-4 transition-transform " + (expanded ? "rotate-180" : "")} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                    <td className="hidden px-4 py-4 text-sm text-slate-700 lg:table-cell">{amount(campaign.spend, campaign.account.currency)}</td>
                    <td className={mobileField}>
                      <p className="mb-2 text-xs font-semibold text-slate-600 lg:hidden">Product Parent</p>
                      <SearchableParentPicker
                        parents={parents}
                        value={draft.productParentId}
                        onChange={(productParentId) =>
                          patchDraft(campaign.id, { productParentId })
                        }
                      />
                    </td>
                    <td className={mobileField}>
                      <p className="mb-2 text-xs font-semibold text-slate-600 lg:hidden">Merchant</p>
                      <select
                        value={draft.merchantId}
                        onChange={(event) =>
                          patchDraft(campaign.id, {
                            merchantId: event.target.value,
                          })
                        }
                        className="w-full min-w-0 rounded-xl border bg-white px-3 py-2.5 text-base lg:w-52 lg:py-2 lg:text-sm"
                      >
                        <option value="">OMS (Default)</option>
                        {merchants.map((merchant) => (
                          <option key={merchant.id} value={merchant.id}>
                            {merchant.name}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-xs text-slate-500 lg:max-w-52 lg:text-[11px]">
                        Main Merchant receives the remaining campaign spend after any partial allocation.
                      </p>

                      <div className="mt-3 w-full min-w-0 rounded-xl border border-dashed bg-slate-50 p-2.5 lg:w-52">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Partial Merchant
                        </p>
                        <select
                          value={draft.partialMerchantId}
                          onChange={(event) =>
                            patchDraft(campaign.id, {
                              partialMerchantId: event.target.value,
                            })
                          }
                          className="mt-2 w-full min-w-0 rounded-lg border bg-white px-2 py-2 text-base lg:text-xs"
                        >
                          <option value="">No partial merchant</option>
                          {merchants
                            .filter((merchant) => merchant.id !== draft.merchantId)
                            .map((merchant) => (
                              <option key={merchant.id} value={merchant.id}>
                                {merchant.name}
                              </option>
                            ))}
                        </select>

                        <div className="mt-2 flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-500">$</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            max={campaign.spend}
                            value={draft.partialAmountUsd}
                            onChange={(event) =>
                              patchDraft(campaign.id, {
                                partialAmountUsd: event.target.value,
                              })
                            }
                            placeholder="0.00"
                            className="min-w-0 flex-1 rounded-lg border bg-white px-2 py-2 text-base lg:text-xs"
                          />
                        </div>

                        <div className="mt-2 rounded-lg bg-white px-2 py-2 text-[11px] text-slate-600">
                          <div className="flex justify-between gap-2">
                            <span>Partial</span>
                            <strong>{amount(partialAmount, campaign.account.currency)}</strong>
                          </div>
                          <div className="mt-1 flex justify-between gap-2">
                            <span>Main remainder</span>
                            <strong>{amount(mainRemainder, campaign.account.currency)}</strong>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className={mobileField}>
                      <p className="mb-2 text-xs font-semibold text-slate-600 lg:hidden">Sources (multiple)</p>
                      <div className="max-h-48 w-full min-w-0 overflow-y-auto rounded-xl border p-2 lg:max-h-40 lg:w-64">
                        {sources.map((source) => {
                          const checked = draft.sourceIds.includes(source.id);
                          return (
                            <label
                              key={source.id}
                              className="flex min-h-10 cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-sm hover:bg-slate-50 lg:min-h-0 lg:py-1.5 lg:text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(event) => {
                                  const next = event.target.checked
                                    ? [...draft.sourceIds, source.id]
                                    : draft.sourceIds.filter((id) => id !== source.id);
                                  patchDraft(campaign.id, {
                                    sourceIds: Array.from(new Set(next)),
                                  });
                                }}
                              />
                              <span>
                                {source.name}
                                <span className="ml-1 text-slate-400">({source.type})</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </td>
                    <td className={mobileField}>
                      <p className="mb-2 text-xs font-semibold text-slate-600 lg:hidden">Connect Existing Ad</p>
                      <CampaignConnectionPicker
                        campaign={campaign}
                        campaigns={campaigns}
                        pending={pending}
                        onConnect={handleConnectCampaign}
                        onDisconnect={handleDisconnectCampaign}
                      />
                    </td>
                  </tr>
                );
              })}

              {!visibleCampaigns.length ? (
                <tr className="block lg:table-row">
                  <td colSpan={6} className="block px-6 py-10 text-center text-sm text-slate-500 lg:table-cell">
                    {campaigns.length
                      ? "No campaigns match the selected filters. Change the filters or search."
                      : "No campaigns found. Connect Meta and run Sync Now first."}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-3 rounded-b-3xl border-t bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between lg:p-5">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {dirtyMappings.length} unsaved mapping change{dirtyMappings.length === 1 ? "" : "s"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Map campaigns anywhere in the list. Nothing is written until you press Update All Mappings.
            </p>
            {invalidDirtyMappings.length ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {invalidDirtyMappings.length} changed campaign(s) are incomplete.
              </p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={handleSaveAllMappings}
            disabled={
              pending ||
              !dirtyMappings.length ||
              Boolean(invalidDirtyMappings.length)
            }
            className="min-h-11 rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
          >
            {pending
              ? "Updating Mappings..."
              : "Update All Mappings" +
                (dirtyMappings.length ? " (" + dirtyMappings.length + ")" : "")}
          </button>
        </div>
      </section>

      <section className="overflow-hidden rounded-3xl border bg-white shadow-sm">
        <div className="border-b px-5 py-4">
          <h2 className="text-lg font-semibold text-slate-900">Recent Sync Runs</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full">
            <thead className="bg-slate-50">
              <tr className="border-b">
                <Th>Started</Th>
                <Th>Account</Th>
                <Th>Mode</Th>
                <Th>Date Range</Th>
                <Th>Status</Th>
                <Th>Campaigns</Th>
                <Th>Rows</Th>
                <Th>Message</Th>
              </tr>
            </thead>
            <tbody>
              {syncRuns.map((run) => (
                <tr key={run.id} className="border-b last:border-b-0">
                  <Td>{formatDateTime(run.startedAt)}</Td>
                  <Td>{run.accountName}</Td>
                  <Td>{run.mode}</Td>
                  <Td>{run.fromDate} → {run.toDate}</Td>
                  <Td>{run.status}</Td>
                  <Td>{run.campaignsSeen}</Td>
                  <Td>{run.rowsSynced}</Td>
                  <Td>{run.message || "-"}</Td>
                </tr>
              ))}
              {!syncRuns.length ? (
                <tr>
                  <td colSpan={8} className="px-6 py-8 text-center text-sm text-slate-500">
                    No sync runs yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Summary({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      <p className="mt-2 break-words text-xl font-bold text-slate-900">{value}</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-2 block text-sm font-medium text-slate-700">{label}</label>
      {children}
    </div>
  );
}

function Th({
  children,
  center,
}: {
  children: React.ReactNode;
  center?: boolean;
}) {
  return (
    <th
      className={
        "px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 " +
        (center ? "text-center" : "text-left")
      }
    >
      {children}
    </th>
  );
}

function Td({
  children,
  center,
}: {
  children: React.ReactNode;
  center?: boolean;
}) {
  return (
    <td
      className={
        "px-4 py-4 text-sm text-slate-700 " +
        (center ? "text-center" : "text-left")
      }
    >
      {children}
    </td>
  );
}
