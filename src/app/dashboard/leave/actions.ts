"use server";

import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import { bangladeshBusinessDateToUtc, getBangladeshDateInputValue } from "@/lib/bangladesh-time";
import { STAFF_ROLES } from "@/lib/recruitment";
import { deliverHrMail } from "@/lib/hr-email/send";

export type LeaveActionState = { success: boolean; message: string };

function field(form: FormData, name: string) { return String(form.get(name) || "").trim(); }
function dateValue(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Invalid date.");
  const parsed = bangladeshBusinessDateToUtc(value);
  if (getBangladeshDateInputValue(parsed) !== value) throw new Error("Invalid date.");
  return parsed;
}
async function getActor() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;
  const { prisma } = await import("@/lib/prisma");
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, role: true, status: true } });
  if (!user?.status) return null;
  return { prisma, user };
}
function isStaff(role: string) { return role === "MANAGER" || (STAFF_ROLES as readonly string[]).includes(role); }
function refresh(userId: string) {
  revalidatePath("/dashboard/leave");
  revalidatePath("/dashboard/finance/salary");
  revalidatePath("/dashboard/finance/salary/" + userId);
  revalidatePath("/dashboard/finance/my-salary");
  revalidatePath("/dashboard/profit-margin");
}
export async function applyLeaveAction(_state: LeaveActionState, form: FormData): Promise<LeaveActionState> {
  const actor = await getActor();
  if (!actor || !isStaff(actor.user.role)) return { success: false, message: "Unauthorized." };
  const { prisma, user } = actor;
  const purpose = field(form, "purpose");
  if (!purpose || purpose.length > 1000) return { success: false, message: "Enter a purpose (up to 1,000 characters)." };
  let startDate: Date, endDate: Date;
  try { startDate = dateValue(field(form,"startDate")); endDate = dateValue(field(form,"endDate")); }
  catch { return { success: false, message: "Select valid leave dates." }; }
  if (startDate > endDate) return { success: false, message: "End date cannot precede start date." };
  try {
    const result = await prisma.$transaction(async tx => {
      const overlap = await tx.staffLeaveApplication.findFirst({ where: { userId: user.id, status: { in: ["PENDING","APPROVED"] }, startDate: { lte: endDate }, endDate: { gte: startDate } }, select: { id: true } });
      if (overlap) return false;
      await tx.staffLeaveApplication.create({ data: { userId: user.id, startDate, endDate, purpose } });
      return true;
    }, { isolationLevel: "Serializable" });
    if (!result) return { success: false, message: "A pending or approved application already overlaps these dates." };
    refresh(user.id);
    return { success: true, message: "Leave application submitted for admin approval." };
  } catch (error) {
    console.error("Leave application failed", error);
    return { success: false, message: "Could not submit leave. Please try again." };
  }
}
export async function reviewLeaveAction(_state: LeaveActionState, form: FormData): Promise<LeaveActionState> {
  const actor = await getActor();
  if (!actor || actor.user.role !== "ADMIN") return { success: false, message: "Unauthorized." };
  const { prisma, user } = actor;
  const id = field(form,"id"), decision = field(form,"decision"), note = field(form,"reviewNote");
  if (!id || !["APPROVE_PAID","APPROVE_UNPAID","REJECTED"].includes(decision) || note.length > 1000) return { success: false, message: "Invalid review." };
  const approved = decision !== "REJECTED";
  const paid = decision === "APPROVE_PAID";
  if (decision === "APPROVE_UNPAID" && (!note || field(form,"confirmUnpaid") !== "on")) return {success:false,message:"Enter a reason and confirm the leave is not a statutory or contractual paid entitlement."};
  try {
    const result = await prisma.$transaction(async tx => {
      const leave = await tx.staffLeaveApplication.findUnique({where:{id}});
      if (!leave || leave.status !== "PENDING") return null;
      if (approved) {
        const overlap = await tx.staffLeaveApplication.findFirst({where:{id:{not:id},userId:leave.userId,status:"APPROVED",startDate:{lte:leave.endDate},endDate:{gte:leave.startDate}},select:{id:true}});
        if (overlap) return null;
      }
      const changed = await tx.staffLeaveApplication.updateMany({where:{id,status:"PENDING"},data:{status:approved?"APPROVED":"REJECTED",paid:approved?paid:true,reviewNote:note||null,reviewedById:user.id,reviewedAt:new Date()}});
      if (changed.count !== 1) return null;
      const staff = await tx.staffEmploymentProfile.findUnique({where:{userId:leave.userId},select:{email:true,user:{select:{name:true}}}});
      const decisionLabel = approved ? (paid ? "Approved — Paid Leave" : "Approved — Non-paid Leave") : "Rejected";
      const mail = await tx.hrEmailLog.create({data:{eventKey:"leave-review:"+id,eventType:"LEAVE_REVIEW",staffUserId:leave.userId,recipient:staff?.email||null,subject:"Leave application: "+decisionLabel}});
      return {userId:leave.userId,mailId:mail.id,body:"Dear "+(staff?.user.name||"Employee")+",\n\nYour leave application for "+getBangladeshDateInputValue(leave.startDate)+" to "+getBangladeshDateInputValue(leave.endDate)+" has been "+decisionLabel+".\nPlease check your OMS Leave page for details.\n\nTrendy Deals BD | HR"};
    }, { isolationLevel: "Serializable" });
    if (!result) return { success: false, message: "Application already reviewed or overlaps approved leave." };
    refresh(result.userId);
    const delivery = await deliverHrMail(result.mailId,result.body).catch(()=>({status:"UNKNOWN",message:"Email status could not be confirmed; check Email Activity."}));
    return { success: true, message: (approved ? (paid ? "Approved as paid leave. Salary is protected." : "Approved as non-paid leave. Unworked leave days will not accrue salary.") : "Leave application rejected.") + " " + delivery.message };
  } catch (error) {
    console.error("Leave review failed", error);
    return { success: false, message: "Unable to review. Please retry." };
  }
}
export async function cancelLeaveAction(_state: LeaveActionState, form: FormData): Promise<LeaveActionState> {
  const actor = await getActor();
  if (!actor || !isStaff(actor.user.role)) return {success:false,message:"Unauthorized."};
  const result = await actor.prisma.staffLeaveApplication.updateMany({where:{id:field(form,"id"),userId:actor.user.id,status:"PENDING"},data:{status:"CANCELLED"}});
  if (!result.count) return {success:false,message:"Only your pending application can be cancelled."};
  refresh(actor.user.id);
  return {success:true,message:"Application cancelled."};
}
