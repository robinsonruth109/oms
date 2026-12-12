"use client";
import { useActionState, useState } from "react";
import { applyLeaveAction, reviewLeaveAction, cancelLeaveAction, type LeaveActionState } from "./actions";
const empty: LeaveActionState = { success:false, message:"" };
const input = "min-h-11 w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";
function Feedback({state}:{state:LeaveActionState}) {
  return state.message ? <p role="status" className={state.success?"text-sm text-emerald-700":"text-sm text-rose-700"}>{state.message}</p>:null;
}
export function LeaveForm({today}:{today:string}) {
  const [state,action,pending]=useActionState(applyLeaveAction,empty);
  const [start,setStart]=useState(today);
  const [end,setEnd]=useState(today);
  const days = start && end && end>=start ? Math.round((Date.parse(end)-Date.parse(start))/86400000)+1 : 0;
  return <form action={action} className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="min-w-0 text-sm font-medium">From Date<input type="date" name="startDate" required value={start} onChange={e=>{setStart(e.target.value); if(end<e.target.value)setEnd(e.target.value);}} className={input}/></label>
      <label className="min-w-0 text-sm font-medium">To Date<input type="date" name="endDate" min={start} required value={end} onChange={e=>setEnd(e.target.value)} className={input}/></label>
    </div>
    <p className="text-sm text-slate-500">{days} calendar day(s), inclusive.</p>
    <label className="block text-sm font-medium">Purpose / Reason<textarea name="purpose" required maxLength={1000} rows={4} placeholder="Explain why you need leave" className={input}/></label>
    <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Admin will approve leave as paid or non-paid. Paid leave earns salary; non-paid leave does not earn salary for days not worked.</p>
    <Feedback state={state}/>
    <button disabled={pending||days<1} className="min-h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white disabled:opacity-50">{pending?"Submitting...":"Submit Leave Application"}</button>
  </form>;
}
export function ReviewForm({id}:{id:string}) {
  const [state,action,pending]=useActionState(reviewLeaveAction,empty);
  return <form action={action} className="space-y-2"><input type="hidden" name="id" value={id}/><label className="block text-xs font-medium">Admin note (optional)<textarea name="reviewNote" rows={2} maxLength={1000} className={input}/></label><label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" name="confirmUnpaid" className="mt-0.5"/>For non-paid leave only: I confirm this leave is not a legally or contractually paid entitlement. A review note is required.</label><div className="flex flex-wrap gap-2"><button name="decision" value="APPROVE_PAID" disabled={pending} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve Paid Leave</button><button name="decision" value="APPROVE_UNPAID" disabled={pending} className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve Non-paid Leave</button><button name="decision" value="REJECTED" disabled={pending} className="rounded-xl border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50">Reject</button></div><Feedback state={state}/></form>;
}
export function CancelForm({id}:{id:string}) {
  const [state,action,pending]=useActionState(cancelLeaveAction,empty);
  return <form action={action}><input type="hidden" name="id" value={id}/><button disabled={pending} className="rounded-lg border px-3 py-2 text-xs font-semibold text-slate-600">Cancel Request</button><Feedback state={state}/></form>;
}
