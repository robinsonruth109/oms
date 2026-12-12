import type { SalaryTransactionType } from "@prisma/client";

import { bangladeshBusinessDateToUtc, getBangladeshDateInputValue } from "@/lib/bangladesh-time";

async function getPrisma() {
  const { prisma } = await import("@/lib/prisma");
  return prisma;
}

export const SALARY_TRANSACTION_LABELS: Record<SalaryTransactionType, string> = {
  BONUS: "Bonus",
  ADVANCE_SALARY: "Advance Salary",
  LIABILITY_ADD: "Company Owes Employee / Other Payable",
  LIABILITY_PAYMENT: "Liability Payment",
  FINE: "Fine",
  PARTIAL_SALARY: "Partial Salary",
  FULL_SALARY: "Full Salary",
  LOAN_ISSUE: "Employee Loan Disbursement",
  LOAN_THIRD_PARTY: "Loan Paid on Employee Behalf",
  LOAN_RECOVERY: "Loan Recovery from Salary",
  LOAN_REPAYMENT: "Employee Loan Cash / Bank Repayment",
};

export function normalizeSalaryMonth(value: string) {
  const month = String(value || "").trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error("Invalid salary month.");
  }
  return month;
}

export function previousSalaryMonth(today = getBangladeshDateInputValue()) {
  const [year, month] = today.slice(0,7).split("-").map(Number);
  return new Date(Date.UTC(year,month-2,1)).toISOString().slice(0,7);
}
export function salaryPaymentWindow(month:string) {
  const [year,m] = normalizeSalaryMonth(month).split("-").map(Number);
  const next = new Date(Date.UTC(year,m,1)).toISOString().slice(0,7);
  return {start:next+"-10",end:next+"-20",month:next};
}
export const LOAN_TYPES: SalaryTransactionType[] = ["LOAN_ISSUE","LOAN_THIRD_PARTY","LOAN_RECOVERY","LOAN_REPAYMENT"];
export function calculateLoanBalance(rows: Array<{type:SalaryTransactionType;amount:unknown}>) {
  return Math.round(rows.reduce((sum,r)=>sum+(r.type==="LOAN_ISSUE"||r.type==="LOAN_THIRD_PARTY"?money(r.amount):r.type==="LOAN_RECOVERY"||r.type==="LOAN_REPAYMENT"?-money(r.amount):0),0)*100)/100;
}
export async function getEmployeeLoanLedger(userId:string) {
  const prisma = await getPrisma();
  const rows=await prisma.salaryTransaction.findMany({where:{userId,type:{in:LOAN_TYPES}},include:{salaryMonth:{select:{monthDate:true}}},orderBy:[{transactionDate:"desc"},{createdAt:"desc"}]});
  return {rows,balance:calculateLoanBalance(rows)};
}
export function salaryMonthDate(value: string) {
  const month = normalizeSalaryMonth(value);
  return bangladeshBusinessDateToUtc(`${month}-01`);
}

export function money(value: unknown) {
  const numberValue = Number(value ?? 0);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

// Apply the new policy from December 2026; preserve earlier payroll calculations.
export const ATTENDANCE_SALARY_START_MONTH = "2026-12";
export type SalaryDay = { date: string; status: "PRESENT" | "AUTO_PRESENT" | "LATE" | "PAID_LEAVE" | "UNPAID_LEAVE" | "ABSENT" | "REVIEW" | "TODAY_PENDING" | "FUTURE" | "NOT_EMPLOYED"; rate: number; earned: number; note: string; approvedLeave: boolean };
export type SalaryAttendance = { days: SalaryDay[]; daysInMonth: number; dailyRate: number; earned: number; absentDeduction: number; pendingAmount: number; pendingDays: number; presentDays: number; paidLeaveDays: number; unpaidLeaveDays: number; unpaidLeaveDeduction: number; absentDays: number };
export async function getSalaryAttendance(userId: string, month: string, base: unknown, increment: unknown): Promise<SalaryAttendance | undefined> {
  month = normalizeSalaryMonth(month);
  if (month < ATTENDANCE_SALARY_START_MONTH) return undefined;
  const prisma = await getPrisma();
  const [year, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const nextMonth = new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10);
  const start = salaryMonthDate(month);
  const end = bangladeshBusinessDateToUtc(nextMonth);
  const today = getBangladeshDateInputValue();
  const [attendance, reviews, profile, staff, approvedLeaves, user] = await Promise.all([
    prisma.attendance.findMany({ where: { userId, attendanceDate: { gte: start, lt: end } }, select: { attendanceDate: true, attendAt: true, status: true } }),
    prisma.salaryAttendanceReview.findMany({ where: { userId, dayDate: { gte: start, lt: end } } }),
    prisma.salaryProfile.findUnique({ where: { userId }, select: { createdAt: true } }),
    prisma.staffEmploymentProfile.findUnique({ where: { userId }, select: { permanentJoinDate: true, terminationDate: true, employmentStatus: true } }),
    prisma.staffLeaveApplication.findMany({ where: { userId, status: "APPROVED", startDate: { lt: end }, endDate: { gte: start } }, select: { startDate: true, endDate: true, paid: true } }),
    prisma.user.findUnique({where:{id:userId},select:{role:true}}),
  ]);
  const attendanceExempt = user?.role === "CLEANING_STAFF";
  const joining = staff?.permanentJoinDate ? getBangladeshDateInputValue(staff.permanentJoinDate) : staff ? null : profile ? getBangladeshDateInputValue(profile.createdAt) : null;
  const termination = staff?.terminationDate ? getBangladeshDateInputValue(staff.terminationDate) : null;
  const present = new Map(attendance.map(row => [getBangladeshDateInputValue(row.attendanceDate), row]));
  const decisions = new Map(reviews.map(row => [getBangladeshDateInputValue(row.dayDate), row]));
  const leaveRanges = approvedLeaves.map(leave => ({ start: getBangladeshDateInputValue(leave.startDate), end: getBangladeshDateInputValue(leave.endDate), paid: leave.paid }));
  const cents = Math.round((money(base) + money(increment)) * 100);
  const days: SalaryDay[] = [];
  let earnedCents=0, absentCents=0, pendingCents=0, pendingDays=0, presentDays=0, paidLeaveDays=0, unpaidLeaveDays=0, unpaidLeaveCents=0, absentDays=0;
  for (let day=1; day<=daysInMonth; day++) {
    const date = month + "-" + String(day).padStart(2,"0");
    const rateCents = Math.round(cents * day / daysInMonth) - Math.round(cents * (day-1) / daysInMonth);
    const record = present.get(date), decision = decisions.get(date);
    const approvedLeave = leaveRanges.find(leave => date >= leave.start && date <= leave.end);
    let status: SalaryDay["status"];
    if (!joining || date < joining || (termination && date > termination)) status="NOT_EMPLOYED";
    else if (date > today) status="FUTURE";
    else if (attendanceExempt && approvedLeave) { if (approvedLeave.paid) {status="PAID_LEAVE";paidLeaveDays++;} else {status="UNPAID_LEAVE";unpaidLeaveDays++;unpaidLeaveCents+=rateCents;} }
    else if (attendanceExempt && decision) { if (decision.paid) {status="PAID_LEAVE";paidLeaveDays++;} else {status="ABSENT";absentDays++;absentCents+=rateCents;} }
    else if (attendanceExempt) { status="AUTO_PRESENT"; presentDays++; }
    else if (record?.attendAt && record.status !== "ABSENT") { status=record.status === "LATE" ? "LATE" : "PRESENT"; presentDays++; }
    else if (approvedLeave?.paid) { status="PAID_LEAVE"; paidLeaveDays++; }
    else if (approvedLeave) { status="UNPAID_LEAVE"; unpaidLeaveDays++; unpaidLeaveCents+=rateCents; }
    else if (decision?.paid) { status="PAID_LEAVE"; paidLeaveDays++; }
    else if (date === today) status="TODAY_PENDING";
    else if (decision && !decision.paid) { status="ABSENT"; absentDays++; absentCents+=rateCents; }
    else { status="REVIEW"; pendingDays++; pendingCents+=rateCents; }
    const credited = ["PRESENT","AUTO_PRESENT","LATE","PAID_LEAVE"].includes(status) ? rateCents : 0;
    earnedCents+=credited;
    days.push({date,status,rate:rateCents/100,earned:credited/100,approvedLeave:Boolean(approvedLeave),note:approvedLeave ? (approvedLeave.paid ? "Approved paid leave" : "Approved non-paid leave") : status==="AUTO_PRESENT" ? "Cleaning Staff — attendance exempt; automatic salary credit" : decision?.note || ""});
  }
  return {days,daysInMonth,dailyRate:cents/100/daysInMonth,earned:earnedCents/100,absentDeduction:absentCents/100,pendingAmount:pendingCents/100,pendingDays,presentDays,paidLeaveDays,unpaidLeaveDays,unpaidLeaveDeduction:unpaidLeaveCents/100,absentDays};
}

export type SalaryTotals = {
  baseSalary: number;
  increment: number;
  bonus: number;
  salaryGross: number;
  attendanceEarned: number;
  attendanceDeduction: number;
  unpaidLeaveDeduction: number;
  attendancePending: number;
  overpaid: number;
  fine: number;
  salaryDue: number;
  advance: number;
  partialPaid: number;
  fullPaid: number;
  salaryPaid: number;
  loanRecovery: number;
  salaryBalance: number;
  liability: number;
  liabilityPaid: number;
  liabilityBalance: number;
  totalOutstanding: number;
};

export function calculateSalaryTotals(input: {
  baseSalary: unknown;
  incrementAmount: unknown;
  transactions: Array<{ type: SalaryTransactionType; amount: unknown }>;
  attendance?: SalaryAttendance;
}): SalaryTotals {
  const baseSalary = money(input.baseSalary);
  const increment = money(input.incrementAmount);

  let bonus = 0;
  let fine = 0;
  let advance = 0;
  let partialPaid = 0;
  let fullPaid = 0;
  let liability = 0;
  let liabilityPaid = 0;
  let loanRecovery = 0;

  for (const transaction of input.transactions) {
    const amount = money(transaction.amount);
    switch (transaction.type) {
      case "BONUS":
        bonus += amount;
        break;
      case "FINE":
        fine += amount;
        break;
      case "ADVANCE_SALARY":
        advance += amount;
        break;
      case "PARTIAL_SALARY":
        partialPaid += amount;
        break;
      case "FULL_SALARY":
        fullPaid += amount;
        break;
      case "LOAN_RECOVERY":
        loanRecovery += amount;
        break;
      case "LIABILITY_ADD":
        liability += amount;
        break;
      case "LIABILITY_PAYMENT":
        liabilityPaid += amount;
        break;
    }
  }

  const attendanceEarned = input.attendance?.earned ?? baseSalary + increment;
  const salaryGross = attendanceEarned + bonus;
  const salaryDue = Math.max(0, salaryGross - fine);
  const salaryPaid = advance + partialPaid + fullPaid;
  const salaryBalance = Math.max(0, Math.round((salaryDue - salaryPaid - loanRecovery)*100)/100);
  const liabilityBalance = Math.max(0, liability - liabilityPaid);

  return {
    baseSalary,
    increment,
    bonus,
    salaryGross,
    attendanceEarned,
    attendanceDeduction: input.attendance?.absentDeduction ?? 0,
    unpaidLeaveDeduction: input.attendance?.unpaidLeaveDeduction ?? 0,
    attendancePending: input.attendance?.pendingAmount ?? 0,
    overpaid: Math.max(0, salaryPaid + loanRecovery - salaryDue),
    fine,
    salaryDue,
    advance,
    partialPaid,
    fullPaid,
    salaryPaid,
    loanRecovery,
    salaryBalance,
    liability,
    liabilityPaid,
    liabilityBalance,
    totalOutstanding: salaryBalance + liabilityBalance,
  };
}

export async function findOldestUnpaidSalaryMonth(
  userId: string,
  throughMonth: string
) {
  const prisma = await getPrisma();
  const normalizedThroughMonth = normalizeSalaryMonth(throughMonth);
  const profile = await prisma.salaryProfile.findUnique({
    where: { userId },
  });

  if (!profile || !profile.enabled) {
    throw new Error("Salary is not configured for this employee.");
  }

  const startMonth = getBangladeshDateInputValue(profile.createdAt).slice(0, 7);
  let [year, month] = startMonth.split("-").map(Number);
  const [endYear, endMonth] = normalizedThroughMonth.split("-").map(Number);

  while (year < endYear || (year === endYear && month <= endMonth)) {
    const candidateMonth = `${year}-${String(month).padStart(2, "0")}`;
    const salaryMonth = await ensureSalaryMonth(userId, candidateMonth);
    const totals = calculateSalaryTotals({
      baseSalary: salaryMonth.baseSalary,
      incrementAmount: salaryMonth.incrementAmount,
      transactions: salaryMonth.transactions,
      attendance: await getSalaryAttendance(userId, candidateMonth, salaryMonth.baseSalary, salaryMonth.incrementAmount),
    });

    if (totals.salaryBalance > 0.009) {
      return {
        month: candidateMonth,
        salaryMonth,
        totals,
      };
    }

    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return null;
}

export async function ensureSalaryMonth(userId: string, month: string) {
  const prisma = await getPrisma();
  const monthDate = salaryMonthDate(month);

  const existing = await prisma.salaryMonth.findUnique({
    where: {
      userId_monthDate: {
        userId,
        monthDate,
      },
    },
    include: {
      transactions: true,
    },
  });

  if (existing) return existing;

  const profile = await prisma.salaryProfile.findUnique({
    where: { userId },
  });

  if (!profile || !profile.enabled) {
    throw new Error("Salary is not configured for this employee.");
  }

  return prisma.salaryMonth.upsert({
    where: { userId_monthDate: { userId, monthDate } },
    update: {},
    create: {
      userId,
      salaryProfileId: profile.id,
      monthDate,
      baseSalary: profile.baseSalary,
      incrementAmount: profile.incrementAmount,
    },
    include: {
      transactions: true,
    },
  });
}

export async function getSalaryMonthWithFallback(userId: string, month: string) {
  const prisma = await getPrisma();
  const monthDate = salaryMonthDate(month);

  const existing = await prisma.salaryMonth.findUnique({
    where: {
      userId_monthDate: {
        userId,
        monthDate,
      },
    },
    include: {
      transactions: {
        orderBy: [{ transactionDate: "desc" }, { createdAt: "desc" }],
        include: {
          createdByUser: {
            select: { id: true, name: true, username: true },
          },
        },
      },
    },
  });

  if (existing) return existing;

  const profile = await prisma.salaryProfile.findUnique({ where: { userId } });
  if (!profile) return null;

  return {
    id: "",
    userId,
    salaryProfileId: profile.id,
    monthDate,
    baseSalary: profile.baseSalary,
    incrementAmount: profile.incrementAmount,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    transactions: [],
  };
}
