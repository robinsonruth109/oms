import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { STAFF_ROLES } from "@/lib/recruitment";
import { formatBangladeshDate, getBangladeshDateInputValue } from "@/lib/bangladesh-time";
import { LeaveForm, ReviewForm, CancelForm } from "./leave-forms";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const colors: Record<string,string> = {PENDING:"bg-amber-100 text-amber-800", APPROVED:"bg-emerald-100 text-emerald-800", REJECTED:"bg-rose-100 text-rose-800", CANCELLED:"bg-slate-100 text-slate-600"};

export default async function LeavePage() {
  const session=await getServerSession(authOptions);
  if(!session?.user?.id) redirect("/login");
  const {prisma}=await import("@/lib/prisma");
  const user=await prisma.user.findUnique({where:{id:session.user.id},select:{id:true,role:true,status:true}});
  if(!user?.status) redirect("/login");
  const admin=user.role==="ADMIN";
  if(!admin && user.role!=="MANAGER" && !(STAFF_ROLES as readonly string[]).includes(user.role)) redirect("/dashboard");
  const requests=await prisma.staffLeaveApplication.findMany({where:admin?{}:{userId:user.id},include:{user:{select:{name:true,username:true,role:true}},reviewedBy:{select:{name:true}}},orderBy:[{createdAt:"desc"}]});
  const ordered=[...requests.filter(r=>r.status==="PENDING"),...requests.filter(r=>r.status!=="PENDING")];
  return <div className="space-y-6">
    <section className="rounded-3xl bg-white p-5 shadow-sm"><h1 className="text-2xl font-bold text-slate-900">{admin?"Leave Management":"My Leave Applications"}</h1><p className="mt-1 text-sm text-slate-500">{admin?"Approve staff requests as paid or non-paid leave, or reject.":"Request leave and track its approval status."}</p></section>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[{label:"Pending",count:requests.filter(r=>r.status==="PENDING").length},{label:"Paid Leave",count:requests.filter(r=>r.status==="APPROVED"&&r.paid).length},{label:"Non-paid Leave",count:requests.filter(r=>r.status==="APPROVED"&&!r.paid).length},{label:"Rejected",count:requests.filter(r=>r.status==="REJECTED").length},{label:"Cancelled",count:requests.filter(r=>r.status==="CANCELLED").length}].map(item=><div key={item.label} className="rounded-2xl border bg-white p-4"><span className="text-xs text-slate-500">{item.label}</span><p className="text-2xl font-bold">{item.count}</p></div>)}</div>
    {!admin?<section className="rounded-3xl border bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold">New Leave Application</h2><LeaveForm today={getBangladeshDateInputValue()}/></section>:null}
    <section className="rounded-3xl border bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold">{admin?"Staff Requests":"Application History"}</h2><div className="space-y-3">{ordered.map(r=>{
      const days=Math.round((r.endDate.getTime()-r.startDate.getTime())/86400000)+1;
      return <article key={r.id} className="rounded-2xl border p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div>{admin?<p className="font-bold">{r.user.name} <span className="text-xs font-normal text-slate-500">@{r.user.username} · {r.user.role}</span></p>:null}<p className="font-semibold">{formatBangladeshDate(r.startDate)} – {formatBangladeshDate(r.endDate)}</p><p className="text-xs text-slate-500">{days} day(s) · Applied {formatBangladeshDate(r.createdAt)}</p></div><span className={"rounded-full px-3 py-1 text-xs font-bold "+(r.status==="APPROVED"&&!r.paid?"bg-orange-100 text-orange-800":colors[r.status])}>{r.status==="APPROVED"?(r.paid?"APPROVED · PAID":"APPROVED · NON-PAID"):r.status}</span></div><p className="my-3 whitespace-pre-wrap break-words text-sm text-slate-700">{r.purpose}</p>{r.reviewNote?<p className="mb-2 text-sm text-slate-600">Admin note: {r.reviewNote}</p>:null}{r.reviewedAt?<p className="mb-2 text-xs text-slate-500">Reviewed {formatBangladeshDate(r.reviewedAt)}{r.reviewedBy?" by "+r.reviewedBy.name:""}</p>:null}{r.status==="PENDING"?(admin?<ReviewForm id={r.id}/>:<CancelForm id={r.id}/>):null}</article>;
    })}{!ordered.length?<p className="p-4 text-center text-sm text-slate-500">No leave applications yet.</p>:null}</div></section>
  </div>;
}
