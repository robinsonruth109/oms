"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { deleteAdsCostUpload, saveAdsCostUpload, saveAdsCostMappings, connectCsvCampaign, disconnectCsvCampaign } from "./actions";

type Parent = { id: string; sku: string; name: string };
type Merchant = { id: string; name: string };
type Target = { id: string; type: "CSV" | "META"; campaignName: string; detail: string; productParentId: string; sourceIds: string[]; reportGroupId: string | null };
type Source = { id: string; name: string; type: string };
type Account = { id: string; name: string; metaAccountId: string };
type Item = { id: string; campaignName: string; amountSpent: number; productParentId: string | null; sourceIds: string[]; reportGroupId: string | null; mainMerchantId: string | null; partialMerchantId: string | null; partialAmountUsd: number };
type Upload = { id: string; uploadDate: string; fileName: string | null; scopeKey: string | null; totalAmount: number; items: Item[] };
type Draft = { productParentId: string; sourceIds: string[]; mainMerchantId: string; partialMerchantId: string; partialAmountUsd: number };
const savedDraft = (r: Item): Draft => ({productParentId:r.productParentId||"", sourceIds:r.sourceIds, mainMerchantId:r.mainMerchantId||"", partialMerchantId:r.partialMerchantId||"", partialAmountUsd:r.partialAmountUsd});

const money = (value: number) => "$ " + Number(value).toFixed(2);
const field = "w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-800 lg:text-sm";
const primary = "rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50";
const secondary = "rounded-xl border px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50";
function ParentPicker({ parents, value, onChange, disabled }: { parents: Parent[]; value: string; onChange: (id: string) => void; disabled: boolean }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const current = parents.find(p => p.id === value);
  const matches = parents.filter(p => (p.sku + " " + p.name).toLowerCase().includes(query.toLowerCase().trim()));
  return <div className="relative w-full min-w-0 lg:min-w-[210px]">
    <button type="button" disabled={disabled} onClick={() => { setOpen(!open); setQuery(""); }} title={current ? current.sku + " · " + current.name : ""} className={field + " text-left break-words"}>
      {current ? current.sku + " · " + current.name : "Select product parent"}
    </button>
    {open ? <div className="mt-1 w-full rounded-xl border bg-white p-2 shadow-sm">
      <input autoFocus value={query} onChange={e => setQuery(e.target.value)} className={field} placeholder="Search code or name" />
      <button type="button" className="w-full border-b px-2 py-2 text-left text-xs text-slate-500" onClick={() => { onChange(""); setOpen(false); }}>Clear selection</button>
      <div className="max-h-56 overflow-y-auto overscroll-contain">
        {matches.map(p => <button type="button" key={p.id} onClick={() => { onChange(p.id); setOpen(false); }} className="block w-full border-b px-2 py-2 text-left text-xs hover:bg-slate-50"><strong>{p.sku}</strong> · {p.name}</button>)}
        {!matches.length && <p className="p-2 text-xs text-slate-500">No matching products</p>}
      </div>
      <button type="button" className="w-full px-2 py-2 text-xs text-slate-500" onClick={() => setOpen(false)}>Close</button>
    </div> : null}
  </div>;
}
function SourcePicker({sources,value,onChange,disabled}: {sources:Source[];value:string[];onChange:(ids:string[])=>void;disabled:boolean}) {
  return <div className="max-h-48 w-full min-w-0 space-y-2 overflow-y-auto rounded-xl border p-3 lg:max-h-40 lg:min-w-[220px]">
    {sources.map(s=><label key={s.id} className="flex min-h-9 items-start gap-2 text-sm lg:min-h-0 lg:text-xs"><input type="checkbox" checked={value.includes(s.id)} disabled={disabled} onChange={e=>onChange(e.target.checked?[...value,s.id]:value.filter(id=>id!==s.id))}/><span>{s.name} <span className="text-slate-400">({s.type})</span></span></label>)}
  </div>;
}
function ConnectPicker({row,targets,disabled,onConnect,onDisconnect}: {row:Item;targets:Target[];disabled:boolean;onConnect:(t:Target)=>void;onDisconnect:()=>void}) {
  const [open,setOpen]=useState(false);
  const [search,setSearch]=useState("");
  const members=targets.filter(t=>t.reportGroupId && t.reportGroupId===row.reportGroupId && !(t.type==="CSV"&&t.id===row.id));
  const matches=targets.filter(t=>!(t.type==="CSV"&&t.id===row.id) && (!row.reportGroupId||t.reportGroupId!==row.reportGroupId) && (t.campaignName+" "+t.detail).toLowerCase().includes(search.toLowerCase()));
  return <div className="w-full min-w-0 lg:min-w-[240px] lg:max-w-[330px]">
    {row.reportGroupId?<div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
      <strong>Connected campaign group</strong><div className="mt-1">{members.length+1} connected campaigns</div>
      <div className="mt-2 flex flex-wrap gap-2"><button type="button" className="font-semibold underline" onClick={()=>setOpen(!open)}>{open?"Hide":"View all"}</button><button type="button" disabled={disabled} onClick={onDisconnect} className="text-red-700 underline">Disconnect</button></div>
      {open?<div className="mt-2 max-h-44 space-y-2 overflow-y-auto overscroll-contain">{members.map(t=><div key={t.type+t.id} className="break-words border-t border-emerald-200 pt-1">{t.campaignName}<p className="text-[10px] opacity-70">{t.type} · {t.detail}</p></div>)}</div>:null}
    </div>:<><button type="button" disabled={disabled} className={secondary+" w-full"} onClick={()=>{setOpen(!open);setSearch("");}}>Connect existing ad</button>
      {open?<div className="mt-1 rounded-xl border bg-white p-2">
        <input autoFocus value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search mapped CSV / Meta ads" className={field}/>
        <div className="mt-2 max-h-60 overflow-y-auto overscroll-contain">{matches.map(t=><button key={t.type+t.id} type="button" disabled={disabled} onClick={()=>{onConnect(t);setOpen(false);}} className="block w-full break-words border-b p-2 text-left text-xs hover:bg-slate-50 disabled:opacity-50"><strong>{t.campaignName}</strong><p className="mt-1 text-[10px] text-slate-500">{t.type} · {t.detail}</p></button>)}{!matches.length?<p className="p-2 text-xs text-slate-500">No mapped campaigns found.</p>:null}</div>
      </div>:null}</>}
  </div>;
}
export default function AdsCostUploadClient({ parents, sources, accounts, merchants, metaTargets, uploads }: { parents: Parent[]; sources: Source[]; accounts: Account[]; merchants: Merchant[]; metaTargets: Target[]; uploads: Upload[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [files, setFiles] = useState<File[]>([]);
  const [inputKey, setInputKey] = useState(0);
  const [fallbackDate, setFallbackDate] = useState("");
  const [scopeKey, setScopeKey] = useState("");
  const [notice, setNotice] = useState<string[]>([]);
  const [progress, setProgress] = useState("");
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("UNMAPPED");
  const [search, setSearch] = useState("");
  const [expandedCampaign, setExpandedCampaign] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkParent, setBulkParent] = useState("");
  const [bulkSources, setBulkSources] = useState<string[]>([]);
  const [bulkMerchant, setBulkMerchant] = useState("");
  const [connectionFilter,setConnectionFilter] = useState("ALL");
  const scopeLabel = (key: string | null) => key === "ALL" ? "All accounts" : key ? accounts.find(a => a.id === key)?.name || "Saved ad account" : "Legacy CSV · fallback";
  const allRows = useMemo(() => uploads.flatMap(u => u.items.map(i => ({ ...i, date: u.uploadDate, fileName: u.fileName, scopeKey: u.scopeKey }))), [uploads]);
  const targets: Target[] = [...metaTargets,...allRows.filter(r=>r.productParentId && r.sourceIds.length).map(r=>({id:r.id,type:"CSV" as const,campaignName:r.campaignName,detail:r.date+" · "+(r.fileName||"CSV"),productParentId:r.productParentId!,sourceIds:r.sourceIds,reportGroupId:r.reportGroupId}))];
  const dates = useMemo(() => [...new Set(uploads.map(u => u.uploadDate))], [uploads]);
  const datedRows = allRows.filter(r => !date || r.date === date);
  const filtered = datedRows.filter(r => {
    const mapped = Boolean(r.productParentId && r.sourceIds.length);
    return (connectionFilter==="ALL" || (connectionFilter==="CONNECTED" ? Boolean(r.reportGroupId) : !r.reportGroupId)) && (status === "ALL" || (status === "MAPPED" ? mapped : !mapped)) && (!search || (r.campaignName + " " + (r.fileName || "")).toLowerCase().includes(search.toLowerCase()));
  });
  const pageSize = 35;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const activePage = Math.min(page, pages);
  const visible = filtered.slice((activePage - 1) * pageSize, activePage * pageSize);
  const selectedSet = new Set(selected);
  const unmapped = datedRows.filter(r => !r.productParentId || !r.sourceIds.length);
  const draftFor = (r: Item): Draft => drafts[r.id] || savedDraft(r);
  function edit(r: Item, patch: Partial<Draft>) {
    setDrafts(prev => ({ ...prev, [r.id]: { ...(prev[r.id] || savedDraft(r)), ...patch } }));
  }
  function uploadFiles() {
    if (!files.length || !scopeKey) return;
    if (!window.confirm("Different files on the same date are added together. CSV covers the selected account/day instead of Meta spend. Check that the files do not contain overlapping spend. Continue?")) return;
    const batch = [...files];
    setNotice([]);
    startTransition(async () => {
      const messages: string[] = [];
      for (let i = 0; i < batch.length; i++) {
        const file = batch[i];
        setProgress("Importing " + (i + 1) + "/" + batch.length + " · " + file.name);
        try {
          if (file.size > 500000) throw new Error("Maximum file size is 500 KB. Export smaller daily reports.");
          const result = await saveAdsCostUpload({ fileName: file.name, csvText: await file.text(), fallbackDate, scopeKey });
          messages.push((result.success ? "✓ " : "Error: ") + result.message);
        } catch (error) {
          messages.push("Error: " + file.name + " · " + (error instanceof Error ? error.message : "Import failed."));
        }
        setNotice([...messages]);
      }
      setProgress("");
      setFiles([]);
      setInputKey(k => k + 1);
      setStatus("UNMAPPED");
      setConnectionFilter("ALL");
      setDate("");
      setPage(1);
      router.refresh();
    });
  }
  function handleSaveMappings() {
    const changes = Object.entries(drafts).map(([id, d]) => ({ id, ...d }));
    if (!changes.length) return;
    if (changes.some(d => Boolean(d.productParentId) !== Boolean(d.sourceIds.length))) { setNotice(["Choose Product Parent and at least one Source for each edited campaign, or clear both."]); return; }
    startTransition(async () => {
      try {
        const result = await saveAdsCostMappings(changes);
        setNotice([result.message]);
        if (result.success) { setDrafts({}); setSelected([]); router.refresh(); }
      } catch { setNotice(["Mapping save failed. Try again; existing spend is safe."]); }
    });
  }
  function applyBulkMapping() {
    if (!bulkParent || !bulkSources.length || !selected.length) return;
    setDrafts(prev => ({ ...prev, ...Object.fromEntries(selected.map(id => [id, { productParentId: bulkParent, sourceIds: bulkSources, mainMerchantId:bulkMerchant, partialMerchantId:"", partialAmountUsd:0 }])) }));
  }
  function handleDelete(id: string) {
    if (!window.confirm("Delete this date's uploaded file and its mapping? Profit Margin will be recalculated using remaining data.")) return;
    startTransition(async () => {
      const result = await deleteAdsCostUpload(id);
      setNotice([result.message]);
      if (result.success) {
        const removed = new Set(uploads.find(u => u.id === id)?.items.map(i => i.id) || []);
        setDrafts(prev => Object.fromEntries(Object.entries(prev).filter(([key]) => !removed.has(key))));
        setSelected(prev => prev.filter(key => !removed.has(key)));
        router.refresh();
      }
    });
  }
  function handleConnect(row: Item,target: Target) {
    if (drafts[row.id]) {setNotice(["Save this campaign's mapping before connecting."]);return;}
    if (!window.confirm("Connect with " + target.campaignName + "? Unmapped campaign will inherit its Product, Sources and Main Merchant.")) return;
    startTransition(async()=>{const result=await connectCsvCampaign({itemId:row.id,targetId:target.id,targetType:target.type});setNotice([result.message]);if(result.success)router.refresh();});
  }
  function handleDisconnect(row: Item) {
    if (!window.confirm("Disconnect this campaign from its group? Spend and mapping will remain.")) return;
    startTransition(async()=>{const result=await disconnectCsvCampaign(row.id);setNotice([result.message]);if(result.success)router.refresh();});
  }


  return <div className="space-y-6">
    <section className="rounded-3xl border bg-white p-5 shadow-sm">
      <h2 className="mb-3 text-lg font-semibold">Bulk CSV Upload</h2>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="space-y-1 text-sm font-medium">CSV files<input key={inputKey} type="file" accept=".csv,text/csv" multiple disabled={pending} onChange={e => setFiles(Array.from(e.target.files || []))} className={field} /></label>
        <label className="space-y-1 text-sm font-medium">Ad account coverage<select value={scopeKey} disabled={pending} onChange={e => setScopeKey(e.target.value)} className={field}><option value="">Choose report coverage</option><option value="ALL">All accounts / combined reports</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.metaAccountId})</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium">Fallback date (only if CSV has no date)<input type="date" value={fallbackDate} disabled={pending} onChange={e => setFallbackDate(e.target.value)} className={field} /></label>
      </div>
      <p className="mt-3 text-xs text-slate-500">Reporting starts/ends determine each day. Export daily breakdown in USD. Different files for the same date/account are accepted and added together. Identical re-uploads are skipped. CSV takes precedence over Meta for the selected account/day; do not upload overlapping CSV spend.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" disabled={pending || !files.length || !scopeKey} onClick={uploadFiles} className={primary}>{progress || "Upload " + files.length + " file(s)"}</button>{files.length ? <span className="text-sm text-slate-500">{files.map(f => f.name).join(", ")}</span> : null}</div>
      {notice.length ? <div role="status" className="mt-4 space-y-1 rounded-xl bg-slate-100 p-3 text-sm">{notice.map((n,i) => <p key={i}>{n}</p>)}</div> : null}
    </section>
    <section className="min-w-0 rounded-3xl border bg-white shadow-sm">
      <div className="space-y-4 p-4 lg:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="uploaded-campaign-mapping-heading" className="text-lg font-semibold">Campaign Mapping</h2><button type="button" disabled={pending || !Object.keys(drafts).length} onClick={handleSaveMappings} className={primary+" hidden lg:block"}>{pending ? "Working…" : "Save " + Object.keys(drafts).length + " mapping changes"}</button></div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Campaign rows</p><strong className="text-xl">{datedRows.length}</strong></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Raw uploaded spend</p><strong className="text-xl">{money(datedRows.reduce((sum,r) => sum+r.amountSpent,0))}</strong></div>
          <div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-amber-800">Unmapped spend · {unmapped.length} rows</p><strong className="text-xl">{money(unmapped.reduce((sum,r) => sum+r.amountSpent,0))}</strong></div>
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          <select aria-label="Reporting date" className={field} value={date} onChange={e => {setDate(e.target.value);setPage(1);setSelected([]);}}><option value="">All reporting dates</option>{dates.map(d => <option key={d} value={d}>{d}</option>)}</select>
          <select aria-label="Mapping status" className={field} value={status} onChange={e=>{setStatus(e.target.value);setPage(1);setSelected([]);}}><option value="UNMAPPED">Unmapped</option><option value="MAPPED">Mapped</option><option value="ALL">All campaigns</option></select>
          <select aria-label="Connection status" value={connectionFilter} onChange={e=>{setConnectionFilter(e.target.value);setPage(1);setSelected([]);}} className={field}><option value="ALL">All connections</option><option value="CONNECTED">Connected Ads</option><option value="NOT_CONNECTED">Not Connected</option></select>
          <input aria-label="Search campaigns" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);setSelected([]);}} placeholder="Search campaign or file…" className={field}/>
        </div>
        {selected.length ? <div className="grid items-center gap-2 rounded-xl border bg-slate-50 p-3 md:grid-cols-5"><span className="text-sm font-medium">{selected.length} rows selected</span><ParentPicker parents={parents} value={bulkParent} onChange={setBulkParent} disabled={pending}/><select aria-label="Bulk Main Merchant" className={field} value={bulkMerchant} disabled={pending} onChange={e=>setBulkMerchant(e.target.value)}><option value="">OMS (Default)</option>{merchants.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select><SourcePicker sources={sources} value={bulkSources} onChange={setBulkSources} disabled={pending}/><button type="button" disabled={pending || !bulkParent || !bulkSources.length} onClick={applyBulkMapping} className={secondary}>Apply to selected</button></div> : null}
      </div>
      <div className="flex items-center justify-between gap-2 border-y bg-slate-50 px-4 py-3 text-xs text-slate-600 lg:hidden"><label className="flex min-h-8 items-center gap-2 font-medium"><input type="checkbox" aria-label="Select all visible campaigns" checked={visible.length>0&&visible.every(r=>selectedSet.has(r.id))} onChange={e=>setSelected(prev=>e.target.checked?[...new Set([...prev,...visible.map(r=>r.id)])]:prev.filter(id=>!visible.some(r=>r.id===id)))}/>Select page</label><span>{selected.length?selected.length+" selected":visible.length+" campaigns"}</span></div>
      <div role="region" aria-labelledby="uploaded-campaign-mapping-heading" tabIndex={0} className="max-h-[70vh] overflow-y-auto overflow-x-hidden overscroll-contain lg:overflow-auto">
        <table className="block w-full min-w-0 text-left text-sm lg:table lg:min-w-[1530px] lg:table-fixed">
          <colgroup className="hidden lg:table-column-group"><col className="w-[320px]"/><col className="w-[100px]"/><col className="w-[260px]"/><col className="w-[240px]"/><col className="w-[250px]"/><col className="w-[290px]"/><col className="w-[100px]"/></colgroup>
          <thead className="hidden border-y bg-slate-50 text-xs text-slate-600 lg:sticky lg:top-0 lg:z-20 lg:table-header-group"><tr><th className="sticky left-0 z-30 bg-slate-50 p-3"><label className="flex items-center gap-2"><input type="checkbox" aria-label="Select visible campaigns" checked={visible.length>0&&visible.every(r=>selectedSet.has(r.id))} onChange={e=>setSelected(prev=>e.target.checked?[...new Set([...prev,...visible.map(r=>r.id)])]:prev.filter(id=>!visible.some(r=>r.id===id)))}/>Campaign / Date / Account</label></th>{["Spend","Product Parent","Merchant","Sources (multiple)","Connect existing ad","Action"].map(t=><th key={t} className="p-3 font-semibold">{t}</th>)}</tr></thead>
          <tbody className="block space-y-3 bg-slate-50/70 p-2 sm:p-3 lg:table-row-group lg:space-y-0 lg:bg-white lg:p-0">{visible.map(r=>{
            const d=draftFor(r);
            const owner=d.mainMerchantId||null;
            const expanded=expandedCampaign===r.id;
            const mobileField=(expanded?"block ":"hidden ")+"min-w-0 px-4 pb-4 lg:table-cell lg:p-3";
            return <tr key={r.id} className="block min-w-0 rounded-2xl border bg-white align-top shadow-sm lg:table-row lg:rounded-none lg:border-x-0 lg:border-t-0 lg:shadow-none">
              <td className="block min-w-0 p-4 lg:table-cell lg:sticky lg:left-0 lg:z-10 lg:border-r lg:bg-white lg:p-3">
                <div className="flex items-start gap-2"><input aria-label={"Select "+r.campaignName} type="checkbox" checked={selectedSet.has(r.id)} onChange={e=>setSelected(prev=>e.target.checked?[...prev,r.id]:prev.filter(id=>id!==r.id))} className="mt-1 h-5 w-5 shrink-0 lg:h-4 lg:w-4"/><div className="min-w-0"><p className="break-words font-semibold">{r.campaignName}</p><p className="mt-1 break-words text-xs text-slate-500">{r.date} · {scopeLabel(r.scopeKey)} · {r.fileName}</p></div></div>
                <div className="mt-3 lg:hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <div><p className="text-xs text-slate-500">Spend</p><p className="mt-0.5 text-lg font-bold tabular-nums">{money(r.amountSpent)}</p></div>
                    <div className="flex flex-wrap gap-1.5"><span className={"rounded-full px-2 py-1 text-xs font-medium "+(r.productParentId&&r.sourceIds.length?"bg-emerald-50 text-emerald-800":"bg-amber-50 text-amber-800")}>{r.productParentId&&r.sourceIds.length?"Mapped":"Unmapped"}</span><span className={"rounded-full px-2 py-1 text-xs font-medium "+(r.reportGroupId?"bg-blue-50 text-blue-800":"bg-slate-100 text-slate-600")}>{r.reportGroupId?"Connected":"Not connected"}</span>{drafts[r.id]?<span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">Unsaved</span>:null}</div>
                  </div>
                  <button type="button" aria-expanded={expanded} onClick={()=>setExpandedCampaign(expanded?null:r.id)} className="mt-3 flex min-h-11 w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-800">{expanded?"Hide mapping":"Edit mapping"}<ChevronDown aria-hidden="true" className={"h-4 w-4 transition-transform "+(expanded?"rotate-180":"")}/></button>
                </div>
              </td>
              <td className="hidden whitespace-nowrap p-3 font-semibold lg:table-cell">{money(r.amountSpent)}</td>
              <td className={mobileField}><p className="mb-2 text-xs font-semibold text-slate-600 lg:hidden">Product Parent</p><ParentPicker parents={parents} value={d.productParentId} disabled={pending} onChange={id=>{if(id!==d.productParentId)edit(r,{productParentId:id,mainMerchantId:"",partialMerchantId:"",partialAmountUsd:0});}}/></td>
              <td className={mobileField}><p className="mb-2 text-xs font-semibold text-slate-600 lg:hidden">Merchant</p><div className="rounded-xl border p-2 text-xs"><label className="block text-[11px] font-medium text-slate-600">Main Merchant<select aria-label="Main Merchant" disabled={pending||!d.productParentId} value={d.mainMerchantId} onChange={e=>{const id=e.target.value;edit(r,{mainMerchantId:id,...(id&&id===d.partialMerchantId?{partialMerchantId:"",partialAmountUsd:0}:{})});}} className={field+" mt-1"}><option value="">OMS (Default)</option>{merchants.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label><p className="mt-1 text-slate-500">Campaign cost owner. Independent of product stock.</p><label className="mt-3 block text-[11px] font-medium text-slate-500">Partial merchant<select disabled={pending||!d.productParentId} value={d.partialMerchantId} onChange={e=>edit(r,{partialMerchantId:e.target.value,partialAmountUsd:e.target.value?d.partialAmountUsd:0})} className={field+" mt-1"}><option value="">No partial merchant</option>{merchants.filter(m=>m.id!==owner).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label><input type="number" min={0} max={r.amountSpent} step="0.01" aria-label="Partial merchant USD amount" disabled={pending||!d.partialMerchantId} value={d.partialAmountUsd||""} onChange={e=>edit(r,{partialAmountUsd:Number(e.target.value)})} placeholder="0.00" className={field+" mt-2"}/><p className="mt-2 text-slate-500">Main remainder: <strong>{money(Math.max(0,r.amountSpent-d.partialAmountUsd))}</strong></p></div></td>
              <td className={mobileField}><p className="mb-2 text-xs font-semibold text-slate-600 lg:hidden">Sources (multiple)</p><SourcePicker sources={sources} value={d.sourceIds} onChange={ids=>edit(r,{sourceIds:ids})} disabled={pending}/></td>
              <td className={mobileField}><p className="mb-2 text-xs font-semibold text-slate-600 lg:hidden">Connect Existing Ad</p><ConnectPicker row={r} targets={targets} disabled={pending||Boolean(drafts[r.id])} onConnect={target=>handleConnect(r,target)} onDisconnect={()=>handleDisconnect(r)}/></td>
              <td className={mobileField}><button type="button" disabled={pending} onClick={()=>edit(r,{productParentId:"",sourceIds:[],mainMerchantId:"",partialMerchantId:"",partialAmountUsd:0})} className={secondary+" min-h-11 w-full lg:min-h-0 lg:w-auto"}>Unmap</button>{drafts[r.id]?<p className="mt-1 text-xs text-amber-700">Unsaved</p>:null}</td>
            </tr>;
          })}{!visible.length?<tr className="block lg:table-row"><td colSpan={7} className="block p-8 text-center text-slate-500 lg:table-cell">No campaign rows match this filter.</td></tr>:null}</tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t p-4 text-sm"><span>{filtered.length} rows · Page {activePage} of {pages}</span><div className="flex gap-2"><button type="button" disabled={activePage<=1} onClick={()=>setPage(activePage-1)} className={secondary}>Previous</button><button type="button" disabled={activePage>=pages} onClick={()=>setPage(activePage+1)} className={secondary}>Next</button></div></div>
      <div className="space-y-2 rounded-b-3xl border-t bg-slate-50 p-4 lg:hidden"><p className="text-xs font-medium text-slate-600">{Object.keys(drafts).length} unsaved mapping changes</p><button type="button" disabled={pending||!Object.keys(drafts).length} onClick={handleSaveMappings} className={primary+" min-h-11 w-full"}>{pending?"Working…":"Save mapping changes"}</button></div>
    </section>
    <section className="overflow-hidden rounded-3xl border bg-white shadow-sm">
      <h2 className="border-b p-5 text-lg font-semibold">Uploaded Files</h2>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>{["Date","File","Coverage","Campaigns","Unmapped","Amount","Action"].map(t=><th key={t} className="p-3 text-xs font-medium text-slate-500">{t}</th>)}</tr></thead><tbody>{uploads.filter(u=>!date||u.uploadDate===date).map(u=><tr key={u.id} className="border-b"><td className="p-3">{u.uploadDate}</td><td className="p-3">{u.fileName || "N/A"}</td><td className="p-3">{scopeLabel(u.scopeKey)}</td><td className="p-3">{u.items.length}</td><td className="p-3">{u.items.filter(i=>!i.productParentId||!i.sourceIds.length).length}</td><td className="p-3 font-medium">{money(u.totalAmount)}</td><td className="p-3"><button type="button" disabled={pending} onClick={()=>{setDate(u.uploadDate);setSearch(u.fileName||"");setStatus("ALL");setPage(1);}} className={secondary}>Map</button>{" "}<button type="button" disabled={pending} onClick={()=>handleDelete(u.id)} className="rounded-lg border border-red-200 px-3 py-2 text-red-600 disabled:opacity-50">Delete</button></td></tr>)}</tbody></table></div>
    </section>
  </div>;
}
