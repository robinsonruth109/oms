"use client";

import { useActionState, useEffect, useState } from "react";
import { BriefcaseBusiness, UserPlus, UsersRound } from "lucide-react";
import { getRoleDuties } from "@/lib/recruitment/role-duties";
import {
  attachExistingStaffAction,
  createStaffAction,
  type RecruitmentActionState,
} from "./actions";

const initialState: RecruitmentActionState = { success: false, message: "" };

type ExistingUser = { id: string; name: string; username: string; role: string };

function Feedback({ state }: { state: RecruitmentActionState }) {
  if (!state.message) return null;
  return (
    <div className={`rounded-xl px-4 py-3 text-sm ${state.success ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
      {state.message}
    </div>
  );
}

const inputClass = "min-h-11 min-w-0 max-w-full w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-slate-400";
const labelClass = "mb-1.5 block text-sm font-medium text-slate-700";

function DutyPreview({role}:{role:string}) {
  const template=getRoleDuties(role);
  if(!template) return null;
  return <details className="rounded-xl border bg-slate-50 p-4" open><summary className="cursor-pointer text-sm font-semibold">Job Responsibilities · {template.label}</summary><p className="my-2 text-xs text-slate-500">These duties will appear in the joining and appointment letters.</p><ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{template.duties.map(duty=><li key={duty}>{duty}</li>)}</ul></details>;
}

function CommonEmploymentFields({ today, probationRequired, role }: { today: string; probationRequired: boolean; role: string }) {
  return (
    <>
      <label><span className={labelClass}>Father&apos;s Name</span><input name="fatherName" required className={inputClass} placeholder="Father's full name" /></label>
      <label><span className={labelClass}>Phone Number</span><input name="phone" required inputMode="numeric" className={inputClass} placeholder="01XXXXXXXXX" /></label>
      <label><span className={labelClass}>Employee Email (optional)</span><input type="email" name="email" maxLength={254} className={inputClass} placeholder="employee@example.com" /><span className="mt-2 flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" name="confirmEmail" />I verified this is the employee’s email address.</span></label>
      <label><span className={labelClass}>NID Number</span><input name="nidNumber" required inputMode="numeric" className={inputClass} placeholder="10 / 13 / 17 digits" /></label>
      <label><span className={labelClass}>Designation</span><input key={role} name="designation" required defaultValue={getRoleDuties(role)?.designation || ""} className={inputClass} placeholder="Enter designation" /></label>
      <label><span className={labelClass}>Basic Salary (Tk)</span><input name="baseSalary" required type="number" min="1" step="0.01" className={inputClass} /></label>
      {probationRequired ? <label><span className={labelClass}>15-day Period Compensation / Allowance (Tk)</span><input name="probationCompensation" type="number" min="0" step="0.01" defaultValue="0" className={inputClass} /></label> : null}
      <label><span className={labelClass}>Joining Date</span><input name="startDate" required type="date" defaultValue={today} className={inputClass} /></label>
      <label><span className={labelClass}>Duty Start</span><input name="dutyStartTime" required type="time" defaultValue="09:00" className={inputClass} /></label>
      <label><span className={labelClass}>OMS Work Off Deadline</span><input name="workOffDeadline" required type="time" defaultValue="22:00" className={inputClass} /></label>
      <label><span className={labelClass}>Early Exit Settlement Limit (Tk)</span><input name="earlyExitSettlementLimit" type="number" min="0" step="0.01" defaultValue="10000" className={inputClass} /></label>
      <label className="md:col-span-2"><span className={labelClass}>Address</span><textarea name="address" required rows={3} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-slate-400" placeholder="Full present/permanent address" /></label>
    </>
  );
}

export function CreateStaffForm({ today }: { today: string }) {
  const [state, action, pending] = useActionState(createStaffAction, initialState);
  const [key, setKey] = useState(0);
  const [probationRequired, setProbationRequired] = useState(true);
  const [role,setRole]=useState("AGENT");
  useEffect(() => { if (state.success) { setKey((v) => v + 1); setProbationRequired(true); setRole("AGENT"); } }, [state.success]);

  return (
    <section className="rounded-3xl border bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <div className="rounded-xl bg-slate-100 p-2.5"><UserPlus className="h-5 w-5 text-slate-700" /></div>
        <div><h2 className="text-lg font-bold text-slate-900">Appoint New Staff</h2><p className="text-sm text-slate-500">Creates the OMS login, employment and salary profiles with optional 15-day probation.</p></div>
      </div>
      <form key={key} action={action} className="space-y-4">
        <input type="hidden" name="recruitmentMode" value="optional-probation" />
        <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4"><input type="checkbox" name="probationRequired" checked={probationRequired} onChange={(e) => setProbationRequired(e.target.checked)} className="mt-1 h-5 w-5 accent-slate-900" /><span><span className="block font-semibold text-slate-900">Require 15-day Probation Period</span><span className="block text-sm text-slate-600">Uncheck to appoint directly using the joining date.</span></span></label>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <label><span className={labelClass}>Full Name</span><input name="name" required className={inputClass} /></label>
          <label><span className={labelClass}>OMS Role</span><select name="role" value={role} onChange={e=>setRole(e.target.value)} required className={inputClass}><option value="AGENT">AGENT</option><option value="NOTE_AGENT">NOTE AGENT</option><option value="PACKAGING_AGENT">PACKAGING AGENT</option><option value="CLEANING_STAFF">CLEANING STAFF</option><option value="CONTENT_EDITOR">CONTENT EDITOR</option><option value="MANAGER">MANAGER</option></select></label>
          <label><span className={labelClass}>Username</span><input name="username" required autoComplete="off" className={inputClass} /></label>
          <label><span className={labelClass}>Password</span><input name="password" required type="password" minLength={6} autoComplete="new-password" className={inputClass} /></label>
          <CommonEmploymentFields today={today} probationRequired={probationRequired} role={role} />
        </div>
        <DutyPreview role={role}/>
        {probationRequired ? <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
          If the 15-day compensation is set to Tk 0, have the arrangement reviewed for compliance before issuing the documents. The generated Bangla documents expressly preserve any wage/allowance required by applicable law.
        </div> : null}
        <Feedback state={state} />
        <div className="flex justify-end"><button disabled={pending} className="min-h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white disabled:opacity-50">{pending ? "Creating..." : probationRequired ? "Create Staff & Start 15 Days" : "Appoint Staff Directly"}</button></div>
      </form>
    </section>
  );
}

export function AttachExistingStaffForm({ users, today }: { users: ExistingUser[]; today: string }) {
  const [state, action, pending] = useActionState(attachExistingStaffAction, initialState);
  const [key, setKey] = useState(0);
  const [stage, setStage] = useState("PERMANENT");
  const [selectedUser,setSelectedUser]=useState("");
  const selectedRole=users.find(u=>u.id===selectedUser)?.role || "";
  useEffect(() => { if (state.success) { setKey((v) => v + 1); setStage("PERMANENT"); setSelectedUser(""); } }, [state.success]);

  return (
    <section className="rounded-3xl border bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <div className="rounded-xl bg-slate-100 p-2.5"><UsersRound className="h-5 w-5 text-slate-700" /></div>
        <div><h2 className="text-lg font-bold text-slate-900">Add Existing Agent to HR Record</h2><p className="text-sm text-slate-500">Use this for agents who already have an OMS login. Their password is not changed.</p></div>
      </div>
      {users.length === 0 ? <div className="rounded-xl bg-slate-50 px-4 py-4 text-sm text-slate-500">Every active agent already has a staff recruitment record.</div> : (
        <form key={key} action={action} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <label className="xl:col-span-2"><span className={labelClass}>Existing Agent</span><select name="userId" required value={selectedUser} onChange={e=>setSelectedUser(e.target.value)} className={inputClass}><option value="" disabled>Select agent</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name} (@{u.username}) - {u.role}</option>)}</select></label>
            <label><span className={labelClass}>Current Stage</span><select name="stage" value={stage} onChange={(e) => setStage(e.target.value)} className={inputClass}><option value="PERMANENT">Permanent / Existing Staff</option><option value="PROBATION">Start 15-day Period</option></select></label>
            <CommonEmploymentFields today={today} probationRequired={stage === "PROBATION"} role={selectedRole} />
          </div>
          <DutyPreview role={selectedRole}/>
          <Feedback state={state} />
          <div className="flex justify-end"><button disabled={pending} className="min-h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white disabled:opacity-50">{pending ? "Saving..." : "Create HR Record"}</button></div>
        </form>
      )}
    </section>
  );
}

export function RecruitmentInfoBanner() {
  return (
    <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm leading-6 text-blue-950">
      <div className="flex items-center gap-2 font-semibold"><BriefcaseBusiness className="h-4 w-4" /> Recruitment workflow</div>
      <p className="mt-1">Choose optional 15-day preliminary evaluation or direct recruitment. Direct recruits receive joining and appointment documents immediately using the selected joining date. For probation staff, permanent recruitment becomes available after the period.</p>
    </div>
  );
}
