"use client";
import {useState} from "react";
import {addSalaryTransactionAction} from "../../actions";
type Props={userId:string;selectedMonth:string;today:string};
export default function PayAgentForm({userId,selectedMonth,today}:Props){
 const [type,setType]=useState("PARTIAL_SALARY");
 const [month,setMonth]=useState(selectedMonth);
 const loan=["LOAN_ISSUE","LOAN_THIRD_PARTY","LOAN_RECOVERY","LOAN_REPAYMENT"].includes(type);
 const nonCash=type==="LOAN_RECOVERY";
 const actualMonth=["LOAN_ISSUE","LOAN_THIRD_PARTY","LOAN_REPAYMENT"].includes(type);
 const input="min-h-11 w-full min-w-0 rounded-xl border px-3 text-sm";
 return <form action={addSalaryTransactionAction} className="grid gap-3 sm:grid-cols-2">
  <input type="hidden" name="userId" value={userId}/>
  <input type="hidden" name="month" value={month}/>
  <label><span className="mb-1 block text-sm font-medium">Transaction Type</span><select name="type" value={type} onChange={e=>{setType(e.target.value);setMonth(e.target.value==="ADVANCE_SALARY"?today.slice(0,7):selectedMonth)}} className={input}>
   <option value="PARTIAL_SALARY">Partial Salary Payment</option><option value="FULL_SALARY">Full Remaining Salary</option><option value="ADVANCE_SALARY">Advance Salary</option><option value="LIABILITY_PAYMENT">Pay Company Owes Employee</option><option value="LOAN_ISSUE">Give Employee Loan</option><option value="LOAN_THIRD_PARTY">Pay Loan on Employee Behalf</option><option value="LOAN_RECOVERY">Recover Loan from Salary</option><option value="LOAN_REPAYMENT">Employee Repays Loan</option>
  </select></label>
  {type==="FULL_SALARY"?<input type="hidden" name="amount" value="0"/>:<label><span className="mb-1 block text-sm font-medium">Amount (Tk)</span><input name="amount" type="number" min="0.01" step="0.01" required className={input}/></label>}
  {!actualMonth?<label><span className="mb-1 block text-sm font-medium">{type==="ADVANCE_SALARY"?"Advance applies to salary month":"Salary month to settle"}</span><input type="month" required name={type==="ADVANCE_SALARY"?"advanceMonth":"targetMonth"} value={month} onChange={e=>setMonth(e.target.value)} className={input}/></label>:null}
  <label><span className="mb-1 block text-sm font-medium">Actual Transaction Date</span><input type="date" name="transactionDate" defaultValue={today} max={today} required className={input}/></label>
  {!nonCash?<label><span className="mb-1 block text-sm font-medium">Payment Method</span><select name="paymentMethod" className={input}><option>Cash</option><option>Bank</option><option>bKash</option></select></label>:null}
  <label className="sm:col-span-2"><span className="mb-1 block text-sm font-medium">Reason / Reference</span><input name="note" required={loan} placeholder={loan?"Loan purpose, creditor or repayment reference":"Optional payment note"} className={input}/></label>
  {nonCash?<label className="sm:col-span-2 flex items-start gap-2 text-sm"><input type="checkbox" name="authorizedRecovery" required className="mt-1"/>I confirm this deduction is lawful and documented; no cash leaves the company for this recovery.</label>:null}
  <p className="sm:col-span-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{actualMonth?"Loan cash transactions use actual transaction month; balance carries across months.":"Salary month and actual transaction date are independent. Pay only amounts actually due."}</p>
  <button className="sm:col-span-2 min-h-11 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">Record Transaction</button>
 </form>;
}
