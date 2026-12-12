"use client";
import {useEffect,useState} from "react";
import {SIGNATURE_LABELS,validSignatureDate,type SignatureRole,type SignatureMetadata} from "@/lib/recruitment/signature-types";
type Props={userId?:string;employeeName?:string;employeeEmail?:string;canPermanent?:boolean;canProbation?:boolean};
export default function HrSignatureSettings({userId,employeeName,employeeEmail,canPermanent,canProbation}:Props){
  const [assets,setAssets]=useState<SignatureMetadata[]>([]);
  const [busy,setBusy]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [selected,setSelected]=useState<SignatureRole[]>([]);
  const [confirmed,setConfirmed]=useState(false);
  const [signatureDates,setSignatureDates]=useState<Partial<Record<SignatureRole,string>>>({});
  const datesReady=selected.every(role=>validSignatureDate(signatureDates[role]));
  const [consent,setConsent]=useState("");
  const [packet,setPacket]=useState(canPermanent?"PERMANENT":"PROBATION");
  const roles:SignatureRole[]=userId?["EMPLOYEE","WITNESS"]:["CMO","PROPRIETOR"];
  useEffect(()=>{let alive=true;fetch("/api/admin/hr-signatures?userId="+encodeURIComponent(userId||""),{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.success)throw new Error(j.message);if(alive){setAssets(j.assets);setLoaded(true);}}).catch(e=>{if(alive)setError(e.message||"Could not load signatures");});return()=>{alive=false;};},[userId]);
  async function save(role:SignatureRole,form:HTMLFormElement,remove=false){
    setBusy(true);setError("");setNotice("");
    try{
      const body=new FormData(form);body.set("role",role);body.set("userId",userId||"");if(remove)body.set("remove","true");else body.set("authorized",body.get("authorized")==="on"?"true":"false");
      const r=await fetch("/api/admin/hr-signatures",{method:"POST",body});const j=await r.json();if(!r.ok||!j.success)throw new Error(j.message);
      setAssets(j.assets);setSelected([]);setSignatureDates({});setConfirmed(false);setConsent("");form.reset();setNotice(remove?"Signature removed.":"Private signature saved.");
    }catch(e){setError(e instanceof Error?e.message:"Save failed");}finally{setBusy(false);}
  }
  async function issue(delivery:"DOWNLOAD"|"EMAIL"="DOWNLOAD"){
    if(!selected.length||!datesReady||!confirmed||!consent.trim())return;
    if(delivery==="EMAIL"&&(!employeeEmail||!window.confirm("Send the confidential HR PDF to "+employeeEmail+"?")))return;
    setBusy(true);setError("");setNotice("");
    try{
      const r=await fetch("/api/recruitment/"+encodeURIComponent(userId||"")+"/signature-packet",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({packet,confirmed,consentReference:consent,delivery,recipient:employeeEmail,confirmRecipient:delivery==="EMAIL",selected:assets.filter(a=>selected.includes(a.role)).map(a=>({role:a.role,version:a.version,signatureDate:signatureDates[a.role]}))})});
      if(!r.ok){const j=await r.json();throw new Error(j.message);}
      if(delivery==="EMAIL"){const j=await r.json();setNotice(j.message||"Email sent.");}
      else {const url=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=url;a.download="hr-signature-copy.pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);setNotice("Authorized signature-image copy generated and issuance recorded.");}
      setConfirmed(false);setConsent("");setSelected([]);setSignatureDates({});
    }catch(e){setError(e instanceof Error?e.message:"Generation failed");}finally{setBusy(false);}
  }
  return <section className="space-y-4 rounded-3xl border bg-white p-5 shadow-sm sm:p-6">
    <div><h2 className="text-lg font-bold text-slate-900">{userId?"Employee & Witness Signatures":"Company Signatures"}</h2><p className="mt-1 text-sm text-slate-600">Private PNG signature images. Upload only with the signer's permission. Ordinary PDF downloads remain unsigned.</p></div>
    <div className="grid gap-4 md:grid-cols-2">{roles.map(role=>{
      const asset=assets.find(a=>a.role===role);
      const name=role==="CMO"?"Abdullah Al Sabbir":role==="PROPRIETOR"?"Abdullah Al Azad":role==="EMPLOYEE"?employeeName:asset?.signerName;
      return <form key={role} onSubmit={e=>{e.preventDefault();void save(role,e.currentTarget);}} className="space-y-3 rounded-xl border p-4"><p className="font-semibold">{SIGNATURE_LABELS[role]} Signature</p><p className="text-sm text-slate-600">{name||"Witness"}</p><p className="text-xs text-slate-500">{asset?"PNG saved in private bucket":"No signature uploaded"}</p>
        {role==="WITNESS"?<input name="signerName" placeholder="Witness full name" defaultValue={asset?.signerName||""} required className="w-full rounded-lg border p-2 text-sm"/>:null}
        <label className="block text-sm">PNG signature (max 1 MB)<input type="file" name="file" accept="image/png" required className="mt-2 block w-full rounded-lg border p-2 text-sm"/></label>
        <label className="flex items-start gap-2 text-xs"><input name="authorized" type="checkbox" required className="mt-0.5"/>The signer has authorized storage of this image.</label>
        <div className="flex flex-wrap gap-2"><button disabled={busy||!loaded} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{asset?"Replace PNG":"Upload PNG"}</button>{asset?<button type="button" disabled={busy} onClick={e=>{const form=e.currentTarget.form;if(form&&window.confirm("Remove this stored signature?"))void save(role,form,true);}} className="rounded-lg border px-4 py-2 text-sm text-rose-700">Remove</button>:null}</div>
      </form>;
    })}</div>
    {userId&&(canPermanent||canProbation)?<div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="font-semibold">Generate PDF with authorized signature images</h3>
      <p className="text-xs text-slate-600">Review the unsigned packet first. Select only signers who have approved this exact document. Witness is applied only to agreements. PNG images are not certificate-based digital signatures.</p>
      <select value={packet} onChange={e=>{setPacket(e.target.value);setConfirmed(false);}} className="w-full rounded-lg border bg-white p-2 text-sm">{canPermanent?<option value="PERMANENT">Joining + Appointment + Agreement</option>:null}{canProbation?<option value="PROBATION">Probation appointment + agreement</option>:null}</select>
      <div className="grid gap-2 sm:grid-cols-2">{assets.map(a=><label key={a.role} className="flex gap-2 text-sm"><input type="checkbox" checked={selected.includes(a.role)} disabled={busy} onChange={e=>{setSelected(s=>e.target.checked?[...s,a.role]:s.filter(x=>x!==a.role));setConfirmed(false);}}/>{SIGNATURE_LABELS[a.role]} — {a.signerName}</label>)}</div>
      {selected.length>0?<div className="grid gap-3 sm:grid-cols-2">{assets.filter(a=>selected.includes(a.role)).map(a=><label key={a.role} className="block text-sm">{SIGNATURE_LABELS[a.role]} — Signature date <span className="text-rose-600">*</span><input type="date" required value={signatureDates[a.role]||""} onChange={e=>{setSignatureDates(s=>({...s,[a.role]:e.target.value}));setConfirmed(false);}} disabled={busy} className="mt-1 block w-full rounded-lg border bg-white p-2 text-sm"/></label>)}</div>:null}
      <label className="block text-sm">Consent / approval reference<textarea value={consent} onChange={e=>{setConsent(e.target.value);setConfirmed(false);}} maxLength={2000} placeholder="Reference to each selected signer's approval for this packet" rows={2} className="mt-1 w-full rounded-lg border bg-white p-2"/></label>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I have reviewed this packet and have permission from every selected signer to insert their signature image in it.</label>
      <button type="button" disabled={busy||!loaded||!confirmed||!selected.length||!datesReady||!consent.trim()} onClick={()=>void issue()} className="rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy?"Processing...":"Download authorized PDF copy"}</button>
      <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy||!loaded||!confirmed||!selected.length||!datesReady||!consent.trim()||!employeeEmail} onClick={()=>void issue("EMAIL")} className="rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">Send to Email</button><span className="text-xs text-slate-600">{employeeEmail||"Save employee email in Employment Details first."}</span></div>
    </div>:null}
    {notice?<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>:null}{error?<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>:null}
  </section>;
}
