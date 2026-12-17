"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteAdsCostUpload, saveAdsCostUpload, saveAdsCostMappings } from "./actions";

type Parent = { id: string; sku: string; name: string };
type Source = { id: string; name: string; type: string };
type Account = { id: string; name: string; metaAccountId: string };
type Item = { id: string; campaignName: string; amountSpent: number; productParentId: string | null; sourceId: string | null };
type Upload = { id: string; uploadDate: string; fileName: string | null; scopeKey: string | null; totalAmount: number; items: Item[] };
type Draft = { productParentId: string; sourceId: string };

const money = (value: number) => "$ " + Number(value).toFixed(2);
const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800";
const primary = "rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50";
const secondary = "rounded-xl border px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50";
function ParentPicker({ parents, value, onChange, disabled }: { parents: Parent[]; value: string; onChange: (id: string) => void; disabled: boolean }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const current = parents.find(p => p.id === value);
  const matches = parents.filter(p => (p.sku + " " + p.name).toLowerCase().includes(query.toLowerCase().trim())).slice(0, 35);
  return <div className="relative min-w-[210px]">
    <button type="button" disabled={disabled} onClick={() => { setOpen(!open); setQuery(""); }} className={field + " text-left"}>
      {current ? current.sku + " · " + current.name : "Select product parent"}
    </button>
    {open ? <div className="absolute z-30 mt-1 w-[300px] rounded-xl border bg-white p-2 shadow-xl">
      <input autoFocus value={query} onChange={e => setQuery(e.target.value)} className={field} placeholder="Search code or name" />
      <button type="button" className="w-full border-b px-2 py-2 text-left text-xs text-slate-500" onClick={() => { onChange(""); setOpen(false); }}>Clear selection</button>
      <div className="max-h-48 overflow-y-auto">
        {matches.map(p => <button type="button" key={p.id} onClick={() => { onChange(p.id); setOpen(false); }} className="block w-full border-b px-2 py-2 text-left text-xs hover:bg-slate-50"><strong>{p.sku}</strong> · {p.name}</button>)}
        {!matches.length && <p className="p-2 text-xs text-slate-500">No matching products</p>}
      </div>
      <button type="button" className="w-full px-2 py-2 text-xs text-slate-500" onClick={() => setOpen(false)}>Close</button>
    </div> : null}
  </div>;
}
export default function AdsCostUploadClient({ parents, sources, accounts, uploads }: { parents: Parent[]; sources: Source[]; accounts: Account[]; uploads: Upload[] }) {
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
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkParent, setBulkParent] = useState("");
  const [bulkSource, setBulkSource] = useState("");
  const scopeLabel = (key: string | null) => key === "ALL" ? "All accounts" : key ? accounts.find(a => a.id === key)?.name || "Saved ad account" : "Legacy CSV · fallback";
  const allRows = useMemo(() => uploads.flatMap(u => u.items.map(i => ({ ...i, date: u.uploadDate, fileName: u.fileName, scopeKey: u.scopeKey }))), [uploads]);
  const dates = useMemo(() => [...new Set(uploads.map(u => u.uploadDate))], [uploads]);
  const datedRows = allRows.filter(r => !date || r.date === date);
  const filtered = datedRows.filter(r => {
    const mapped = Boolean(r.productParentId && r.sourceId);
    return (status === "ALL" || (status === "MAPPED" ? mapped : !mapped)) && (!search || (r.campaignName + " " + (r.fileName || "")).toLowerCase().includes(search.toLowerCase()));
  });
  const pageSize = 35;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const activePage = Math.min(page, pages);
  const visible = filtered.slice((activePage - 1) * pageSize, activePage * pageSize);
  const selectedSet = new Set(selected);
  const unmapped = datedRows.filter(r => !r.productParentId || !r.sourceId);
  const draftFor = (r: Item): Draft => drafts[r.id] || { productParentId: r.productParentId || "", sourceId: r.sourceId || "" };
  function edit(r: Item, patch: Partial<Draft>) {
    setDrafts(prev => ({ ...prev, [r.id]: { ...(prev[r.id] || { productParentId: r.productParentId || "", sourceId: r.sourceId || "" }), ...patch } }));
  }
  function uploadFiles() {
    if (!files.length || !scopeKey) return;
    if (!window.confirm("These CSV files must be COMPLETE daily reports for the selected account coverage. They take precedence over Meta for that scope/date in Profit Margin. Continue?")) return;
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
      setDate("");
      setPage(1);
      router.refresh();
    });
  }
  function handleSaveMappings() {
    const changes = Object.entries(drafts).map(([id, d]) => ({ id, ...d }));
    if (!changes.length) return;
    if (changes.some(d => Boolean(d.productParentId) !== Boolean(d.sourceId))) { setNotice(["Choose both Product Parent and Source for each edited campaign, or clear both."]); return; }
    startTransition(async () => {
      try {
        const result = await saveAdsCostMappings(changes);
        setNotice([result.message]);
        if (result.success) { setDrafts({}); setSelected([]); router.refresh(); }
      } catch { setNotice(["Mapping save failed. Try again; existing spend is safe."]); }
    });
  }
  function applyBulkMapping() {
    if (!bulkParent || !bulkSource || !selected.length) return;
    setDrafts(prev => ({ ...prev, ...Object.fromEntries(selected.map(id => [id, { productParentId: bulkParent, sourceId: bulkSource }])) }));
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
  const sourceSelect = (value: string, onChange: (v: string) => void) => <select value={value} disabled={pending} onChange={e => onChange(e.target.value)} className={field}><option value="">Select source</option>{sources.map(s => <option key={s.id} value={s.id}>{s.name} ({s.type})</option>)}</select>;

  return <div className="space-y-6">
    <section className="rounded-3xl border bg-white p-5 shadow-sm">
      <h2 className="mb-3 text-lg font-semibold">Bulk CSV Upload</h2>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="space-y-1 text-sm font-medium">CSV files<input key={inputKey} type="file" accept=".csv,text/csv" multiple disabled={pending} onChange={e => setFiles(Array.from(e.target.files || []))} className={field} /></label>
        <label className="space-y-1 text-sm font-medium">Ad account coverage<select value={scopeKey} disabled={pending} onChange={e => setScopeKey(e.target.value)} className={field}><option value="">Choose report coverage</option><option value="ALL">All accounts · complete daily report</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.metaAccountId})</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium">Fallback date (only if CSV has no date)<input type="date" value={fallbackDate} disabled={pending} onChange={e => setFallbackDate(e.target.value)} className={field} /></label>
      </div>
      <p className="mt-3 text-xs text-slate-500">Reporting starts/ends determine each day. Export daily breakdown in USD. Each CSV must cover the full day for its chosen account(s); overlapping snapshots are rejected, and identical re-uploads are skipped. CSV overrides overlapping Meta cost in Profit Margin, not added twice.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" disabled={pending || !files.length || !scopeKey} onClick={uploadFiles} className={primary}>{progress || "Upload " + files.length + " file(s)"}</button>{files.length ? <span className="text-sm text-slate-500">{files.map(f => f.name).join(", ")}</span> : null}</div>
      {notice.length ? <div role="status" className="mt-4 space-y-1 rounded-xl bg-slate-100 p-3 text-sm">{notice.map((n,i) => <p key={i}>{n}</p>)}</div> : null}
    </section>
    <section className="rounded-3xl border bg-white shadow-sm">
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Campaign Mapping</h2><button type="button" disabled={pending || !Object.keys(drafts).length} onClick={handleSaveMappings} className={primary}>{pending ? "Working…" : "Save " + Object.keys(drafts).length + " mapping changes"}</button></div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Campaign rows</p><strong className="text-xl">{datedRows.length}</strong></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Raw uploaded spend</p><strong className="text-xl">{money(datedRows.reduce((sum,r) => sum+r.amountSpent,0))}</strong></div>
          <div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-amber-800">Unmapped spend · {unmapped.length} rows</p><strong className="text-xl">{money(unmapped.reduce((sum,r) => sum+r.amountSpent,0))}</strong></div>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <select aria-label="Reporting date" className={field} value={date} onChange={e => {setDate(e.target.value);setPage(1);setSelected([]);}}><option value="">All reporting dates</option>{dates.map(d => <option key={d} value={d}>{d}</option>)}</select>
          <select aria-label="Mapping status" className={field} value={status} onChange={e=>{setStatus(e.target.value);setPage(1);setSelected([]);}}><option value="UNMAPPED">Unmapped</option><option value="MAPPED">Mapped</option><option value="ALL">All campaigns</option></select>
          <input aria-label="Search campaigns" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);setSelected([]);}} placeholder="Search campaign or file…" className={field}/>
        </div>
        {selected.length ? <div className="grid items-center gap-2 rounded-xl border bg-slate-50 p-3 md:grid-cols-4"><span className="text-sm font-medium">{selected.length} rows selected</span><ParentPicker parents={parents} value={bulkParent} onChange={setBulkParent} disabled={pending}/>{sourceSelect(bulkSource,setBulkSource)}<button type="button" disabled={pending || !bulkParent || !bulkSource} onClick={applyBulkMapping} className={secondary}>Apply to selected</button></div> : null}
      </div>
      <div className="overflow-x-auto pb-32">
        <table className="w-full min-w-[970px] text-left text-sm">
          <thead className="border-y bg-slate-50 text-xs text-slate-600"><tr><th className="p-3"><input aria-label="Select visible campaigns" type="checkbox" checked={visible.length > 0 && visible.every(r=>selectedSet.has(r.id))} onChange={e=>setSelected(prev=>e.target.checked?[...new Set([...prev,...visible.map(r=>r.id)])]:prev.filter(id=>!visible.some(r=>r.id===id)))}/></th>{["Reporting date","Campaign / Account","USD spend","Product Parent","Source","Action"].map(t=><th key={t} className="p-3 font-semibold">{t}</th>)}</tr></thead>
          <tbody>{visible.map(r=>{
            const d=draftFor(r);
            return <tr key={r.id} className="border-b align-top"><td className="p-3"><input aria-label={"Select "+r.campaignName} type="checkbox" checked={selectedSet.has(r.id)} onChange={e=>setSelected(prev=>e.target.checked?[...prev,r.id]:prev.filter(id=>id!==r.id))}/></td><td className="whitespace-nowrap p-3">{r.date}</td><td className="max-w-[340px] p-3"><p className="font-medium">{r.campaignName}</p><p className="mt-1 text-xs text-slate-500">{scopeLabel(r.scopeKey)} · {r.fileName}</p></td><td className="whitespace-nowrap p-3 font-semibold">{money(r.amountSpent)}</td><td className="p-3"><ParentPicker parents={parents} value={d.productParentId} disabled={pending} onChange={id=>edit(r,{productParentId:id})}/></td><td className="min-w-[190px] p-3">{sourceSelect(d.sourceId,id=>edit(r,{sourceId:id}))}</td><td className="p-3"><button type="button" disabled={pending} onClick={()=>edit(r,{productParentId:"",sourceId:""})} className={secondary}>Unmap</button>{drafts[r.id] ? <p className="mt-1 text-xs text-amber-700">Unsaved</p>:null}</td></tr>;
          })}{!visible.length?<tr><td colSpan={7} className="p-8 text-center text-slate-500">No campaign rows match this filter.</td></tr>:null}</tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t p-4 text-sm"><span>{filtered.length} rows · Page {activePage} of {pages}</span><div className="flex gap-2"><button type="button" disabled={activePage<=1} onClick={()=>setPage(activePage-1)} className={secondary}>Previous</button><button type="button" disabled={activePage>=pages} onClick={()=>setPage(activePage+1)} className={secondary}>Next</button></div></div>
    </section>
    <section className="overflow-hidden rounded-3xl border bg-white shadow-sm">
      <h2 className="border-b p-5 text-lg font-semibold">Uploaded Files</h2>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>{["Date","File","Coverage","Campaigns","Unmapped","Amount","Action"].map(t=><th key={t} className="p-3 text-xs font-medium text-slate-500">{t}</th>)}</tr></thead><tbody>{uploads.filter(u=>!date||u.uploadDate===date).map(u=><tr key={u.id} className="border-b"><td className="p-3">{u.uploadDate}</td><td className="p-3">{u.fileName || "N/A"}</td><td className="p-3">{scopeLabel(u.scopeKey)}</td><td className="p-3">{u.items.length}</td><td className="p-3">{u.items.filter(i=>!i.productParentId||!i.sourceId).length}</td><td className="p-3 font-medium">{money(u.totalAmount)}</td><td className="p-3"><button type="button" disabled={pending} onClick={()=>{setDate(u.uploadDate);setSearch(u.fileName||"");setStatus("ALL");setPage(1);}} className={secondary}>Map</button>{" "}<button type="button" disabled={pending} onClick={()=>handleDelete(u.id)} className="rounded-lg border border-red-200 px-3 py-2 text-red-600 disabled:opacity-50">Delete</button></td></tr>)}</tbody></table></div>
    </section>
  </div>;
}
