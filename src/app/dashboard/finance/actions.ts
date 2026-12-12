"use server";

import type { SalaryTransactionType } from "@prisma/client";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { authOptions } from "@/lib/auth";
import {
  bangladeshBusinessDateToUtc,
  getBangladeshDateInputValue,
} from "@/lib/bangladesh-time";
import {
  calculateSalaryTotals,
  getSalaryAttendance,
  ATTENDANCE_SALARY_START_MONTH,
  LOAN_TYPES,
  calculateLoanBalance,
  ensureSalaryMonth,
  money,
  normalizeSalaryMonth,
} from "@/lib/finance/salary";
import {
  DAILY_EXPENSE_TYPES,
  DAILY_PAYMENT_METHODS,
  OFFICE_DAILY_EXPENSE_TYPES,
} from "@/lib/finance/daily-cash";

async function getPrisma() {
  const { prisma } = await import("@/lib/prisma");
  return prisma;
}

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "ADMIN") {
    throw new Error("Unauthorized.");
  }
  return session;
}

async function requireOfficeCostingAccess() {
  const session = await getServerSession(authOptions);
  if (!session?.user || !["ADMIN", "MANAGER"].includes(session.user.role)) {
    throw new Error("Unauthorized.");
  }
  return session;
}

function requiredString(value: FormDataEntryValue | null, field: string) {
  const result = String(value || "").trim();
  if (!result) throw new Error(`${field} is required.`);
  return result;
}

export async function createDailyCostAction(formData: FormData) {
  const session = await requireAdmin();
  const prisma = await getPrisma();

  const costDate = requiredString(formData.get("costDate"), "Date");
  const entryType = requiredString(formData.get("entryType"), "Entry type").toUpperCase();
  const amount = money(formData.get("amount"));
  const paymentMethod = requiredString(formData.get("paymentMethod"), "Method");
  const details = String(formData.get("details") || "").trim();

  if (entryType !== "JOMA" && entryType !== "KHOROCH") {
    throw new Error("Entry type must be Joma or Khoroch.");
  }
  if (!DAILY_PAYMENT_METHODS.includes(paymentMethod as (typeof DAILY_PAYMENT_METHODS)[number])) {
    throw new Error("Method must be Cash, Bank, or bKash.");
  }
  if (amount <= 0) throw new Error("Amount must be greater than 0.");

  let category = "Joma";
  let description = details || "Cash In";
  let note: string | null = details || null;

  if (entryType === "KHOROCH") {
    category = requiredString(formData.get("category"), "Expense type");
    if (!DAILY_EXPENSE_TYPES.includes(category as (typeof DAILY_EXPENSE_TYPES)[number])) {
      throw new Error("Invalid expense type.");
    }
    if (!details) throw new Error("Expense note/details is required.");
    description = details;
    note = details;
  }

  await prisma.financeDailyCost.create({
    data: {
      costDate: bangladeshBusinessDateToUtc(costDate),
      bookType: "GENERAL",
      entryType: entryType as "JOMA" | "KHOROCH",
      category,
      description,
      amount,
      paymentMethod,
      note,
      createdByUserId: session.user.id,
    },
  });

  revalidatePath("/dashboard/finance/daily-costing");
}

export async function deleteDailyCostAction(formData: FormData) {
  await requireAdmin();
  const prisma = await getPrisma();
  const id = requiredString(formData.get("id"), "Cost ID");
  await prisma.financeDailyCost.deleteMany({ where: { id, bookType: "GENERAL" } });
  revalidatePath("/dashboard/finance/daily-costing");
}

export async function createOfficeDailyCostAction(formData: FormData) {
  const session = await requireOfficeCostingAccess();
  const prisma = await getPrisma();

  const costDate = requiredString(formData.get("costDate"), "Date");
  const entryType = requiredString(formData.get("entryType"), "Entry type").toUpperCase();
  const amount = money(formData.get("amount"));
  const paymentMethod = requiredString(formData.get("paymentMethod"), "Method");
  const details = String(formData.get("details") || "").trim();

  if (entryType !== "JOMA" && entryType !== "KHOROCH") {
    throw new Error("Entry type must be Joma or Khoroch.");
  }
  if (!DAILY_PAYMENT_METHODS.includes(paymentMethod as (typeof DAILY_PAYMENT_METHODS)[number])) {
    throw new Error("Method must be Cash, Bank, or bKash.");
  }
  if (amount <= 0) throw new Error("Amount must be greater than 0.");

  let category = "Joma";
  let description = details || "Cash In";
  let note: string | null = details || null;

  if (entryType === "KHOROCH") {
    category = requiredString(formData.get("category"), "Expense type");
    if (!OFFICE_DAILY_EXPENSE_TYPES.includes(category as (typeof OFFICE_DAILY_EXPENSE_TYPES)[number])) {
      throw new Error("Invalid office expense type.");
    }
    if (!details) throw new Error("Expense note/details is required.");
    description = details;
    note = details;
  }

  await prisma.financeDailyCost.create({
    data: {
      costDate: bangladeshBusinessDateToUtc(costDate),
      bookType: "OFFICE",
      entryType: entryType as "JOMA" | "KHOROCH",
      category,
      description,
      amount,
      paymentMethod,
      note,
      createdByUserId: session.user.id,
    },
  });

  revalidatePath("/dashboard/finance/office-daily-costing");
}

export async function deleteOfficeDailyCostAction(formData: FormData) {
  await requireOfficeCostingAccess();
  const prisma = await getPrisma();
  const id = requiredString(formData.get("id"), "Cost ID");
  await prisma.financeDailyCost.deleteMany({ where: { id, bookType: "OFFICE" } });
  revalidatePath("/dashboard/finance/office-daily-costing");
}

export async function saveSalaryProfileAction(formData: FormData) {
  await requireAdmin();
  const prisma = await getPrisma();

  const userId = requiredString(formData.get("userId"), "Employee");
  const baseSalary = money(formData.get("baseSalary"));
  const incrementAmount = money(formData.get("incrementAmount"));
  const note = String(formData.get("note") || "").trim() || null;

  if (baseSalary <= 0) throw new Error("Base salary must be greater than 0.");
  if (incrementAmount < 0) throw new Error("Increment cannot be negative.");

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.role === "ADMIN") {
    throw new Error("Salary can only be configured for an agent user.");
  }

  await prisma.salaryProfile.upsert({
    where: { userId },
    create: {
      userId,
      baseSalary,
      incrementAmount,
      note,
      enabled: true,
    },
    update: {
      baseSalary,
      incrementAmount,
      note,
      enabled: true,
    },
  });

  revalidatePath("/dashboard/finance/salary");
  revalidatePath(`/dashboard/finance/salary/${userId}`);
}

export async function toggleSalaryProfileAction(formData: FormData) {
  await requireAdmin();
  const prisma = await getPrisma();
  const userId = requiredString(formData.get("userId"), "Employee");
  const enabled = String(formData.get("enabled") || "") === "true";

  await prisma.salaryProfile.update({
    where: { userId },
    data: { enabled },
  });

  revalidatePath("/dashboard/finance/salary");
  revalidatePath(`/dashboard/finance/salary/${userId}`);
}

const TRANSACTION_TYPES = new Set<SalaryTransactionType>([
  "BONUS",
  "ADVANCE_SALARY",
  "LIABILITY_ADD",
  "LIABILITY_PAYMENT",
  "FINE",
  "PARTIAL_SALARY",
  "FULL_SALARY",
  ...LOAN_TYPES,
]);

export async function addSalaryTransactionAction(formData: FormData) {
  const session = await requireAdmin();
  const prisma = await getPrisma();

  const userId = requiredString(formData.get("userId"), "Employee");
  const requestedMonth = normalizeSalaryMonth(
    requiredString(formData.get("month"), "Month")
  );
  const rawType = requiredString(
    formData.get("type"),
    "Transaction type"
  ) as SalaryTransactionType;
  if (!TRANSACTION_TYPES.has(rawType)) {
    throw new Error("Invalid salary transaction type.");
  }

  const transactionDate = String(
    formData.get("transactionDate") || getBangladeshDateInputValue()
  ).trim();
  const transactionMonth = normalizeSalaryMonth(transactionDate.slice(0, 7));
  const note = String(formData.get("note") || "").trim() || null;

  let effectiveMonth = requestedMonth;
  let salaryMonth: Awaited<ReturnType<typeof ensureSalaryMonth>>;

  const actualDate = bangladeshBusinessDateToUtc(transactionDate);
  const today = getBangladeshDateInputValue();
  if (getBangladeshDateInputValue(actualDate) !== transactionDate || transactionDate > today) throw new Error("Enter a valid actual transaction date, not a future date.");
  const paymentMethod = String(formData.get("paymentMethod") || "Cash");
  if (!DAILY_PAYMENT_METHODS.includes(paymentMethod as (typeof DAILY_PAYMENT_METHODS)[number])) throw new Error("Invalid payment method.");
  if (LOAN_TYPES.includes(rawType) && !note) throw new Error("Loan transactions require a reason / reference.");
  if (rawType === "LOAN_RECOVERY" && formData.get("authorizedRecovery") !== "on") throw new Error("Confirm lawful, documented authorization for salary recovery.");
  if (["LOAN_ISSUE","LOAN_THIRD_PARTY","LOAN_REPAYMENT"].includes(rawType)) {
    effectiveMonth = transactionMonth;
    salaryMonth = await ensureSalaryMonth(userId, effectiveMonth);
  } else if (rawType === "FINE") {
    // Fines always belong to the Bangladesh calendar month in which they happen,
    // regardless of which historical salary page the admin currently has open.
    effectiveMonth = transactionMonth;
    salaryMonth = await ensureSalaryMonth(userId, effectiveMonth);
  } else if (rawType === "ADVANCE_SALARY") {
    // Advance salary is applied to the exact salary month selected by Admin.
    effectiveMonth = normalizeSalaryMonth(
      requiredString(formData.get("advanceMonth"), "Advance salary month")
    );
    salaryMonth = await ensureSalaryMonth(userId, effectiveMonth);
  } else {
    salaryMonth = await ensureSalaryMonth(userId, effectiveMonth);
  }

  const attendance = await getSalaryAttendance(userId, effectiveMonth, salaryMonth.baseSalary, salaryMonth.incrementAmount);
  if (rawType === "FULL_SALARY" && (effectiveMonth >= today.slice(0,7) || attendance?.pendingDays)) throw new Error("Full salary settlement requires a completed month and reviewed attendance.");
  const totals = calculateSalaryTotals({
    attendance: rawType === "ADVANCE_SALARY" ? undefined : attendance,
    baseSalary: salaryMonth.baseSalary,
    incrementAmount: salaryMonth.incrementAmount,
    transactions: salaryMonth.transactions,
  });

  let amount = Math.round(money(formData.get("amount")) * 100) / 100;

  if (rawType === "FULL_SALARY" && amount <= 0) {
    amount = totals.salaryBalance;
  }

  if (amount <= 0 || amount > 9999999999.99) throw new Error("Enter a valid positive amount.");

  if (["ADVANCE_SALARY", "PARTIAL_SALARY", "FULL_SALARY", "LOAN_RECOVERY"].includes(rawType)) {
    if (totals.salaryBalance <= 0) {
      throw new Error("This salary month is already fully paid.");
    }
    if (amount > totals.salaryBalance + 0.009) {
      const monthText = "salary month " + effectiveMonth;
      throw new Error(
        "Payment cannot exceed " +
          monthText +
          " balance of Tk " +
          totals.salaryBalance.toFixed(2) +
          "."
      );
    }
  }

  if (rawType === "LIABILITY_PAYMENT") {
    if (totals.liabilityBalance <= 0) {
      throw new Error("There is no unpaid liability for this month.");
    }
    if (amount > totals.liabilityBalance + 0.009) {
      throw new Error(
        "Liability payment cannot exceed Tk " +
          totals.liabilityBalance.toFixed(2) +
          "."
      );
    }
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, username: true },
  });
  if (!user) throw new Error("Employee not found.");

  await prisma.$transaction(async (tx) => {
    // Recheck against current committed ledger inside the same serializable transaction.
    const liveMonth = await tx.salaryMonth.findUniqueOrThrow({where:{id:salaryMonth.id},include:{transactions:true}});
    const liveTotals = calculateSalaryTotals({baseSalary:liveMonth.baseSalary,incrementAmount:liveMonth.incrementAmount,transactions:liveMonth.transactions,attendance:rawType==="ADVANCE_SALARY"?undefined:attendance});
    if (["ADVANCE_SALARY","PARTIAL_SALARY","FULL_SALARY","LOAN_RECOVERY"].includes(rawType) && amount > liveTotals.salaryBalance + 0.009) throw new Error("Salary balance changed; refresh before payment.");
    if (rawType==="LIABILITY_PAYMENT" && amount > liveTotals.liabilityBalance+0.009) throw new Error("Liability balance changed; refresh.");
    if (LOAN_TYPES.includes(rawType)) {
      const loans = await tx.salaryTransaction.findMany({where:{userId,type:{in:LOAN_TYPES}},select:{type:true,amount:true,transactionDate:true}});
      if (loans.some(row=>row.transactionDate>actualDate)) throw new Error("Loan entries must be recorded in chronological order.");
      if (["LOAN_RECOVERY","LOAN_REPAYMENT"].includes(rawType) && amount > calculateLoanBalance(loans)+0.009) throw new Error("Amount exceeds employee's outstanding loan.");
    }
    const salaryTransaction = await tx.salaryTransaction.create({
      data: {
        salaryMonthId: salaryMonth.id,
        userId,
        type: rawType,
        amount,
        transactionDate: bangladeshBusinessDateToUtc(transactionDate),
        note,
        createdByUserId: session.user.id,
      },
    });

    if (
      rawType === "ADVANCE_SALARY" ||
      rawType === "PARTIAL_SALARY" ||
      rawType === "FULL_SALARY" || rawType === "LIABILITY_PAYMENT" || rawType === "LOAN_ISSUE" || rawType === "LOAN_THIRD_PARTY" || rawType === "LOAN_REPAYMENT"
    ) {
      const category =
        rawType === "ADVANCE_SALARY" ? "Salary Advance" : rawType === "LIABILITY_PAYMENT" ? "Employee Payable Settlement" : LOAN_TYPES.includes(rawType) ? "Employee Loan" : "Salary";
      const paymentLabel =
        rawType === "ADVANCE_SALARY"
          ? "Salary advance"
          : rawType === "FULL_SALARY"
            ? "Full salary payment"
            : rawType === "PARTIAL_SALARY" ? "Partial salary payment" : rawType.replaceAll("_"," ");

      await tx.financeDailyCost.create({
        data: {
          costDate: bangladeshBusinessDateToUtc(transactionDate),
          bookType: "GENERAL",
          entryType: rawType === "LOAN_REPAYMENT" ? "JOMA" : "KHOROCH",
          category,
          description:
            paymentLabel +
            " - " +
            user.name +
            " (@" +
            user.username +
            ") - " +
            effectiveMonth,
          amount,
          paymentMethod,
          note:
            (note ? note + " | " : "") +
            "Auto-created from Salary Management for salary month " +
            effectiveMonth +
            ".",
          createdByUserId: session.user.id,
          salaryTransactionId: salaryTransaction.id,
        },
      });
    }
  }, { isolationLevel: "Serializable" });

  revalidatePath("/dashboard/finance/salary");
  revalidatePath(`/dashboard/finance/salary/${userId}`);
  revalidatePath("/dashboard/finance/my-salary");
  revalidatePath("/dashboard/finance/daily-costing");

  if (
    effectiveMonth !== requestedMonth &&
    (rawType === "ADVANCE_SALARY" || rawType === "FINE" || LOAN_TYPES.includes(rawType))
  ) {
    redirect(
      `/dashboard/finance/salary/${userId}?month=${encodeURIComponent(
        effectiveMonth
      )}`
    );
  }
}

export async function deleteSalaryTransactionAction(formData: FormData) {
  await requireAdmin();
  const prisma = await getPrisma();
  const id = requiredString(formData.get("id"), "Transaction ID");
  const userId = requiredString(formData.get("userId"), "Employee");

  const record=await prisma.salaryTransaction.findUnique({where:{id},select:{userId:true,type:true}});
  if (!record || record.userId !== userId) throw new Error("Transaction not found.");
  if (LOAN_TYPES.includes(record.type)) throw new Error("Loan ledger entries cannot be deleted; contact payroll administrator for an audited correction.");
  await prisma.salaryTransaction.delete({ where: { id } });
  revalidatePath("/dashboard/finance/daily-costing");
  revalidatePath("/dashboard/finance/salary");
  revalidatePath(`/dashboard/finance/salary/${userId}`);
  revalidatePath("/dashboard/finance/my-salary");
}

export async function reviewSalaryAttendanceAction(formData: FormData) {
  const session = await requireAdmin();
  const prisma = await getPrisma();
  const userId = requiredString(formData.get("userId"), "Employee");
  const date = requiredString(formData.get("date"), "Date");
  const decision = requiredString(formData.get("decision"), "Decision");
  const note = requiredString(formData.get("note"), "Reason").slice(0,250);
  const today = getBangladeshDateInputValue();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || getBangladeshDateInputValue(bangladeshBusinessDateToUtc(date)) !== date || date.slice(0,7) < ATTENDANCE_SALARY_START_MONTH || date > today || !["PAID","ABSENT"].includes(decision) || (decision === "ABSENT" && date === today)) throw new Error("Invalid attendance review.");
  const profile = await prisma.salaryProfile.findUnique({where:{userId}});
  if (!profile) throw new Error("Salary profile not found.");
  const attendance = await getSalaryAttendance(userId,date.slice(0,7),profile.baseSalary,profile.incrementAmount);
  const day = attendance?.days.find(d=>d.date===date);
  if (!day || day.approvedLeave || !["REVIEW","ABSENT","PAID_LEAVE","TODAY_PENDING","AUTO_PRESENT"].includes(day.status)) throw new Error("This day cannot be reviewed.");
  const dayDate=bangladeshBusinessDateToUtc(date);
  await prisma.salaryAttendanceReview.upsert({where:{userId_dayDate:{userId,dayDate}},create:{userId,dayDate,paid:decision==="PAID",note,reviewedById:session.user.id},update:{paid:decision==="PAID",note,reviewedById:session.user.id}});
  revalidatePath("/dashboard/finance/salary");
  revalidatePath(`/dashboard/finance/salary/${userId}`);
  revalidatePath("/dashboard/finance/my-salary");
}
