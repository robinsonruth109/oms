"use client";
import {useEffect,useState,useRef} from "react";
import type {DocumentBrandingConfig} from "@/lib/recruitment/branding";

const defaults:DocumentBrandingConfig={logoData:null,useLogo:true,watermarkEnabled:true,watermarkType:"MIXED"};
export default function DocumentBrandingSettings(){
  const [settings,setSettings]=useState(defaults);
  const [file,setFile]=useState<File|null>(null);
  const [preview,setPreview]=useState<string|null>(null);
  const [remove,setRemove]=useState(false);
  const [loading,setLoading]=useState(true);
  const [ready,setReady]=useState(false);
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const fileInput=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    let active=true;
    fetch("/api/admin/document-branding",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.success)throw new Error(j.message||"Load failed");if(active){setSettings(j.branding);setReady(true);}}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[]);
  useEffect(()=>{
    if(!file){setPreview(null);return;}
    const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url);
  },[file]);
  const logo=remove?null:preview||settings.logoData;
  function selectLogo(next:File|null){
    if(!next)return;
    if(!["image/png","image/jpeg","image/webp"].includes(next.type)||next.size>2*1024*1024){setError("Choose PNG, JPEG or WebP, up to 2 MB.");if(fileInput.current)fileInput.current.value="";return;}
    setFile(next);setRemove(false);setError("");setNotice("");
  }
  async function save(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();setSaving(true);setError("");setNotice("");
    try{
      const body=new FormData();body.set("useLogo",String(settings.useLogo));body.set("watermarkEnabled",String(settings.watermarkEnabled));body.set("watermarkType",settings.watermarkType);body.set("removeLogo",String(remove));if(file)body.set("logo",file);
      const r=await fetch("/api/admin/document-branding",{method:"POST",body});const j=await r.json();
      if(!r.ok||!j.success)throw new Error(j.message||"Save failed");
      setSettings(j.branding);setFile(null);setRemove(false);if(fileInput.current)fileInput.current.value="";setNotice("Saved. New HR PDFs will use this branding.");
    }catch(e){setError(e instanceof Error?e.message:"Save failed");}finally{setSaving(false);}
  }
  return <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="border-b border-slate-200 p-5 sm:p-6"><h2 className="text-lg font-bold text-slate-950">Document Branding</h2><p className="mt-1 text-sm text-slate-600">Company logo and repeating watermark for all HR documents. Logos are stored in the Railway object storage bucket.</p></div>
    {loading?<p className="p-5 text-sm text-slate-500">Loading branding...</p>:<form onSubmit={save} className="grid gap-6 p-5 lg:grid-cols-2 sm:p-6">
      <fieldset disabled={saving||!ready} className="min-w-0 space-y-4 disabled:opacity-60">
        <label className="block text-sm font-semibold text-slate-800">Company Logo<input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>selectLogo(e.target.files?.[0]||null)} className="mt-2 block w-full rounded-xl border p-3 text-sm"/></label>
        <p className="text-xs text-slate-500">PNG, JPEG or WebP up to 2 MB. Transparent PNG is recommended.</p>
        {logo?<div className="flex flex-wrap gap-2"><button type="button" onClick={()=>fileInput.current?.click()} className="rounded-lg border px-3 py-2 text-sm">Replace logo</button><button type="button" onClick={()=>{setFile(null);setRemove(true);if(fileInput.current)fileInput.current.value="";}} className="rounded-lg border border-rose-200 px-3 py-2 text-sm text-rose-700">Remove logo</button></div>:null}
        <label className="flex gap-3 rounded-xl border p-3 text-sm"><input type="checkbox" checked={settings.useLogo} onChange={e=>setSettings(s=>({...s,useLogo:e.target.checked}))}/>Use uploaded logo in document header</label>
        <label className="flex gap-3 rounded-xl border p-3 text-sm"><input type="checkbox" checked={settings.watermarkEnabled} onChange={e=>setSettings(s=>({...s,watermarkEnabled:e.target.checked}))}/>Enable repeating watermark on every page</label>
        {settings.watermarkEnabled?<label className="block text-sm font-semibold">Watermark Type<select value={settings.watermarkType} onChange={e=>setSettings(s=>({...s,watermarkType:e.target.value as DocumentBrandingConfig["watermarkType"]}))} className="mt-2 w-full rounded-xl border p-3"><option value="MIXED">Logo + Text</option><option value="LOGO">Logo only</option><option value="TEXT">Trendy Deals BD text</option></select></label>:null}
        <p className="text-xs text-slate-500">If no logo is saved, text branding is used automatically. The signature areas remain for handwritten signatures.</p>
        <button disabled={saving||!ready} className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{saving?"Saving...":"Save Document Branding"}</button>
      </fieldset>
      <div className="min-w-0"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Live letterhead preview</p><div className="relative isolate overflow-hidden rounded-xl border bg-white p-4 shadow-sm">
        {settings.watermarkEnabled?<div aria-hidden className="pointer-events-none absolute inset-0 -z-10 grid grid-cols-3 grid-rows-5 opacity-[0.045]">{Array.from({length:15},(_,i)=><div key={i} className="flex rotate-[-26deg] items-center justify-center whitespace-nowrap text-[9px] font-bold">{logo&&settings.watermarkType!=="TEXT"&&(settings.watermarkType==="LOGO"||i%2===0)?<img alt="" src={logo} className="h-7 w-16 object-contain"/>:"Trendy Deals BD"}</div>)}</div>:null}
        <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-center gap-3 border-b-2 border-slate-800 bg-white pb-2"><div className={logo&&settings.useLogo?"flex min-w-0 items-center gap-2":"min-w-0"}>{logo&&settings.useLogo?<img src={logo} alt="Trendy Deals BD logo" className="h-12 w-20 shrink-0 object-contain"/>:<p className="text-base font-bold text-slate-900">Trendy Deals BD</p>}<div className="min-w-0 space-y-0.5 text-[10px] leading-tight"><p>প্রোপ্রাইটর: আবদুল্লাহ আল আজাদ</p><p className="text-slate-500">Phone: 01712969880</p><p className="text-slate-500">Authorized by CMO Abdullah Al Sabbir</p></div></div><p className="text-right text-sm font-bold leading-tight">নিয়োগপত্র</p></div>
        <div className="my-4 space-y-2 rounded-lg bg-slate-100/80 p-3 text-xs text-slate-500"><p>কর্মীর নাম: __________________</p><p>পদবি: ______________________</p><p>যোগদানের তারিখ: ______________</p></div><div className="space-y-3 py-2">{Array.from({length:5},(_,i)=><div key={i} className="h-1.5 rounded bg-slate-300/60" style={{width:i===4?"70%":"100%"}}/>)}</div><div className="mt-10 grid grid-cols-2 gap-4 bg-white pt-3 text-[10px]"><p className="border-t pt-2">কর্মীর স্বাক্ষর</p><p className="border-t pt-2">প্রতিষ্ঠানের পক্ষে</p></div>
      </div></div>
      {notice?<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800 lg:col-span-2">{notice}</p>:null}
      {error?<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 lg:col-span-2">{error}</p>:null}
    </form>}</section>;
}
