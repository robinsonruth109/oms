import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { bangladeshDateStartUtc, bangladeshDateEndUtc, getBangladeshDateInputValue } from "@/lib/bangladesh-time";
import { getProfitSnapshot } from "../profit-margin/report";
import { readCampaignStatus } from "@/lib/business-projection/meta-status";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const money = (n: number) => "৳" + n.toLocaleString("en-BD", { maximumFractionDigits: 0 });
const count = (n: number) => Math.round(n).toLocaleString("en-BD");
const pct = (n: number) => (100*n).toFixed(1) + "%";
const ratio = (a: number,b: number) => b > 0 ? a/b : 0;
const shift = (d: string,n: number) => { const t = new Date(d+"T00:00:00Z"); t.setUTCDate(t.getUTCDate()+n); return t.toISOString().slice(0,10); };
const range = (from: string,to: string) => ({gte:bangladeshDateStartUtc(from),lte:bangladeshDateEndUtc(to)});
const panel = "rounded-xl border bg-white p-4 shadow-sm dark:bg-slate-900";
type Campaign = { key:string; name:string; account:string; status:string; activeAds:number; spend:number; purchases:number; spend7:number; purchases7:number; mapped:boolean; valid:boolean; fresh:boolean };
type Ranked = Campaign & { cpa:number|null; cpa7:number|null; group:string; action:string };

function Metric({label,value,detail}:{label:string;value:string;detail?:string}) {
 return <div className={panel}><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p>{detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}</div>;
}

export default async function BusinessProjectionPage() {
 const session = await getServerSession(authOptions);
 if (!session?.user || session.user.role !== "ADMIN") redirect("/dashboard");
 const {prisma} = await import("@/lib/prisma");
 const today = getBangladeshDateInputValue();
 const recentTo = shift(today,-1), recentFrom = shift(today,-30);
 const matureTo = shift(today,-14), matureFrom = shift(matureTo,-29);
 const [year,month] = today.split("-").map(Number);
 const next = new Date(Date.UTC(year,month,1));
 const nextFrom = next.toISOString().slice(0,10);
 const nextTo = new Date(Date.UTC(next.getUTCFullYear(),next.getUTCMonth()+1,0)).toISOString().slice(0,10);
 const days = Number(nextTo.slice(8));
 const [recent,mature,received,matureReceived,accounts,spends,rates,settings] = await Promise.all([
  getProfitSnapshot(recentFrom,recentTo),getProfitSnapshot(matureFrom,matureTo),
  prisma.order.count({where:{createdAt:range(recentFrom,recentTo)}}),
  prisma.order.count({where:{createdAt:range(matureFrom,matureTo)}}),
  prisma.metaAdAccount.findMany({include:{connection:true,campaigns:{include:{mapping:{select:{id:true}}}}}}),
  prisma.metaDailySpend.findMany({where:{spendDate:range(recentFrom,recentTo)},select:{campaignId:true,spendDate:true,amountSpent:true,currency:true,metaPurchases:true}}),
  prisma.dailyDollarRate.findMany({where:{rateDate:range(recentFrom,recentTo)},select:{rateDate:true,usdAmount:true,bdtAmount:true}}),
  prisma.shopSetting.findUnique({where:{id:"default"},select:{defaultDollarRate:true}}),
 ]);
 const status = await Promise.all(accounts.map(readCampaignStatus));
 const rateMap = new Map<string,{usd:number;bdt:number}>();
 for (const r of rates) {const k=getBangladeshDateInputValue(r.rateDate);const v=rateMap.get(k)||{usd:0,bdt:0};v.usd+=Number(r.usdAmount);v.bdt+=Number(r.bdtAmount);rateMap.set(k,v);}
 const fallback = Number(settings?.defaultDollarRate)||127.5;
 const coverage = ratio(mature.verified,mature.shipped);
 const ready = mature.shipped>=30 && coverage>=0.6 && mature.verifiedDelivered>0 && mature.missingCosts===0 && mature.unsupportedCurrencies.length===0 && recent.unsupportedCurrencies.length===0 && recent.shipped>0;
 const contribution = mature.revenue-mature.cogs-mature.deliveryCost-mature.returnCost;
 const breakEven = ready && matureReceived>0 ? Math.max(0,contribution/mature.verified*Math.min(1,mature.shipped/matureReceived)) : null;
 const campaigns = new Map<string,Campaign>();
 const seven = shift(today,-7);
 accounts.forEach((a,i)=>{
  const live=status[i];
  const fresh=!!a.lastSyncAt && a.lastSyncAt.getTime()>=bangladeshDateStartUtc(shift(today,-2)).getTime() && !/FAIL|ERROR/i.test(a.lastSyncStatus||"");
  const liveById=new Map(live.campaigns.map(c=>[c.id,c]));
  for(const c of a.campaigns){
   const l=liveById.get(c.metaCampaignId);
   campaigns.set(c.id,{key:c.id,name:l?.name||c.campaignName,account:a.name,status:l?.status||(live.ok?"NOT_FOUND":"UNVERIFIED"),activeAds:l?.activeAds||0,spend:0,purchases:0,spend7:0,purchases7:0,mapped:!!c.mapping,valid:true,fresh});
   liveById.delete(c.metaCampaignId);
  }
  for(const l of liveById.values()) {const key=a.id+":"+l.id;campaigns.set(key,{key,name:l.name,account:a.name,status:l.status,activeAds:l.activeAds,spend:0,purchases:0,spend7:0,purchases7:0,mapped:false,valid:true,fresh});}
 });
 for(const s of spends) {
  const c=campaigns.get(s.campaignId);if(!c)continue;
  const currency=s.currency.toUpperCase(), d=getBangladeshDateInputValue(s.spendDate), r=rateMap.get(d);
  const fx=currency==="BDT"?1:currency==="USD"?(r&&r.usd>0&&r.bdt>0?r.bdt/r.usd:fallback):null;
  if(fx===null){c.valid=false;continue;}
  const v=Number(s.amountSpent)*fx,p=Number(s.metaPurchases);
  c.spend+=v;c.purchases+=p;if(d>=seven){c.spend7+=v;c.purchases7+=p;}
 }
 const ranked:Ranked[] = [...campaigns.values()].map(c=>{
  const cpa=c.purchases>0?c.spend/c.purchases:null,cpa7=c.purchases7>0?c.spend7/c.purchases7:null;
  let group="Monitor / insufficient data",action="Collect more purchase data; check tracking and product mapping.";
  if(c.status==="UNVERIFIED"||c.status==="UNKNOWN"||c.status==="NOT_FOUND"){group="Status unverified";action="Check Meta connection and permissions; do not scale.";}
  else if(c.status!=="ACTIVE"||c.activeAds===0){group="Inactive / no active ads";action="No scaling recommendation. Review before restarting.";}
  else if(!c.fresh||!c.valid||!c.mapped||breakEven===null||breakEven<=0){action="Refresh insights, verify currency and product mapping, and establish a positive CPA target.";}
  else if(c.purchases>=10&&cpa!==null&&cpa<=breakEven*0.7&&cpa7!==null&&c.purchases7>=3&&cpa7<=breakEven){group="Performing ads";action="Consider a small budget increase; recheck CPA and delivered-order margin after 3 days.";}
  else if((c.purchases>=5&&cpa!==null&&cpa>breakEven)||(c.purchases===0&&c.spend>=breakEven*3)||(c.purchases7>=5&&cpa7!==null&&cpa7>breakEven)){group="Need to upgrade ads";action="Review creative, offer, audience, landing page and purchase tracking; test changes before increasing spend.";}
  return {...c,cpa,cpa7,group,action};
 }).filter(c=>c.spend>0||c.status==="ACTIVE"||c.status==="UNVERIFIED").sort((a,b)=>b.spend-a.spend);
 const groups=["Performing ads","Need to upgrade ads","Monitor / insufficient data","Inactive / no active ads","Status unverified"];
 const scenarios=[{name:"Conservative",factor:.85,adFactor:1},{name:"Expected",factor:1,adFactor:1},{name:"Growth target",factor:1.15,adFactor:1.15}].map(s=>{
  const shipped=recent.shipped/30*days*s.factor, scale=ratio(shipped,mature.verified);
  const revenue=mature.revenue*scale, cogs=mature.cogs*scale, courier=(mature.deliveryCost+mature.returnCost)*scale;
  const ads=recent.ads/30*days*s.adFactor,salary=recent.salary/30*days,operating=(recent.daily+recent.office)/30*days;
  const profit=revenue-cogs-courier-ads-salary-operating;
  return {...s,shipped,delivered:shipped*ratio(mature.verifiedDelivered,mature.verified),returned:shipped*ratio(mature.verifiedReturned,mature.verified),revenue,cogs,courier,ads,salary,operating,profit};
 });
 const expected=scenarios[1];
 const warnings:string[]=[];
 if(!ready)warnings.push("Forecast withheld: requires at least 30 mature shipments, 60% verified settlement coverage, verified deliveries, no missing product costs or unsupported ad currencies, and recent shipments.");
 if(coverage<.9)warnings.push("Settlement coverage is incomplete. Verified parcels may not represent pending parcels; upload settlement files before making major budget decisions.");
 if(mature.partial>0)warnings.push(count(mature.partial)+" partial outcomes in the mature cohort. Review settlement accuracy.");
 if(accounts.length===0||status.some(x=>!x.ok))warnings.push("One or more Meta accounts are unavailable (or none are connected). Ad recommendations and spend forecasts may be incomplete.");
 if(accounts.some(a=>!a.lastSyncAt||a.lastSyncAt<bangladeshDateStartUtc(shift(today,-2))))warnings.push("Meta insights may be stale. Run Ads Cost Sync and reload.");
 const actions=[
  coverage<.9?"Finance: reconcile unsettled mature shipments and missing courier payments.":"Finance: maintain daily settlement reconciliation.",
  mature.missingCosts>0?"Inventory: enter missing product buying costs before trusting profit estimates.":"Inventory: check stock availability and supplier capacity against next-month shipment targets.",
  ranked.some(c=>c.group==="Performing ads")?"Marketing: test incremental budget increases only on the verified active performing campaigns below.":"Marketing: establish reliable purchase tracking and CPA before increasing budgets.",
  ranked.some(c=>c.group==="Need to upgrade ads")?"Marketing: prioritize the upgrade list; review creatives, landing pages, audiences and offer quality.":"Marketing: monitor seven-day CPA and test new creatives regularly.",
  ratio(mature.verifiedReturned,mature.verified)>.2?"Operations: review return reasons, address verification, confirmation calls and courier performance.":"Operations: maintain confirmation and address verification; monitor return rates by source.",
  ready&&expected.profit<0?"Management: expected scenario is loss-making; reduce avoidable costs or improve contribution before expanding.":"Management: compare weekly actuals against the expected scenario; validate incremental profit before scaling."
 ];
 return <main className="space-y-5 p-4 md:p-6">
  <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold">Business Projection</h1><p className="text-sm text-slate-500">Decision intelligence · Finance, operations and Meta advertising</p></div><a href="/dashboard/profit-margin" className="rounded-lg border px-4 py-2 text-sm">Profit Margin ↗</a></header>
  <section className="rounded-xl bg-slate-900 p-5 text-white"><p className="text-sm text-slate-300">NEXT MONTH · {nextFrom} to {nextTo}</p><h2 className="mt-2 text-3xl font-semibold">{ready?money(expected.profit):"Not enough verified data"}</h2><p className="text-sm text-slate-300">Expected operating profit projection · Not a guarantee</p><p className="mt-2 text-xs text-slate-300">Recent demand: {recentFrom} — {recentTo} · Mature settlement cohort: {matureFrom} — {matureTo}</p></section>
  {warnings.length>0&&<section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"><h2 className="font-semibold">Data quality & risks</h2>{warnings.map(w=><p key={w} className="mt-2">• {w}</p>)}</section>}
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
   <Metric label="Recent orders received" value={count(received)} detail="Created in last 30 complete days"/>
   <Metric label="Recent Pathao shipments" value={count(recent.shipped)} detail="Shipment-date cohort"/>
   <Metric label="Verified settlement coverage" value={pct(coverage)} detail={count(mature.verified)+" / "+count(mature.shipped)+" mature shipments"}/>
   <Metric label="Mature delivery success" value={pct(ratio(mature.verifiedDelivered,mature.verified))} detail="Among verified settlements only"/>
   <Metric label="Recent realized revenue" value={money(recent.revenue)}/>
   <Metric label="Recent recorded net profit" value={money(recent.net)} detail="Pending settlements excluded; expenses included"/>
   <Metric label="Recent Meta ad cost" value={money(recent.ads)}/>
   <Metric label="Indicative break-even CPA" value={breakEven===null?"Unavailable":money(breakEven)} detail="Company contribution before overhead; not campaign profit"/>
  </div>
  <section className={panel}><h2 className="text-lg font-semibold">Next-month scenarios</h2><p className="mb-4 text-sm text-slate-500">Recent daily shipments and expenses; mature verified unit economics. Conservative: 15% fewer shipments, same ad budget. Growth: 15% more shipments and ad spend; not a causal prediction.</p>{ready?<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left"><th className="p-2">Metric</th>{scenarios.map(s=><th key={s.name} className="p-2 text-right">{s.name}</th>)}</tr></thead><tbody>{([{label:"Shipments",key:"shipped",fmt:count},{label:"Delivered",key:"delivered",fmt:count},{label:"Returns",key:"returned",fmt:count},{label:"Revenue",key:"revenue",fmt:money},{label:"Product cost",key:"cogs",fmt:money},{label:"Courier / return fees",key:"courier",fmt:money},{label:"Ad budget",key:"ads",fmt:money},{label:"Salary",key:"salary",fmt:money},{label:"Operating costs",key:"operating",fmt:money},{label:"Net profit",key:"profit",fmt:money}] as const).map(r=><tr key={r.key} className={"border-b "+(r.key==="profit"?"font-bold":"")}><td className="p-2">{r.label}</td>{scenarios.map(s=><td key={s.name} className="p-2 text-right tabular-nums">{r.fmt(s[r.key])}</td>)}</tr>)}</tbody></table></div>:<p className="text-sm text-slate-500">Resolve the data-quality issues above to unlock projections.</p>}</section>
  <section className={panel}><h2 className="text-lg font-semibold">Meta ads intelligence</h2><p className="text-sm text-slate-500">Current account, campaign and ad effective status fetched from Meta on page load. Performance uses synced campaign-level spend and Meta-attributed purchases, not verified delivered revenue. Individual ad-level CPA is not available.</p><div className="mt-3 space-y-1 text-sm">{accounts.map((a,i)=><p key={a.id}>{a.name}: {status[i].reason} · Last insight sync: {a.lastSyncAt?getBangladeshDateInputValue(a.lastSyncAt):"Never"}</p>)}</div><div className="mt-4 grid gap-3 md:grid-cols-3">{groups.map(g=><Metric key={g} label={g} value={count(ranked.filter(c=>c.group===g).length)}/>)}</div>
  {groups.map(g=><div key={g} className="mt-5"><h3 className="mb-2 font-semibold">{g}</h3>{ranked.some(c=>c.group===g)?<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left">{["Campaign / account","Current status","30d spend","Purchases","30d CPA","7d CPA","Recommended action"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{ranked.filter(c=>c.group===g).map(c=><tr key={c.key} className="border-b align-top"><td className="p-2 font-medium">{c.name}<p className="text-xs font-normal text-slate-500">{c.account} · {c.mapped?"Mapped":"Unmapped"}</p></td><td className="p-2">{c.status} · {c.activeAds} active ads</td><td className="p-2">{c.valid?money(c.spend):"Currency issue"}</td><td className="p-2">{count(c.purchases)}</td><td className="p-2">{c.valid&&c.cpa!==null?money(c.cpa):"—"}</td><td className="p-2">{c.valid&&c.cpa7!==null?money(c.cpa7):"—"}</td><td className="min-w-48 p-2">{c.action}</td></tr>)}</tbody></table></div>:<p className="text-sm text-slate-500">No campaigns in this group.</p>}</div>)}</section>
  <section className={panel}><h2 className="text-lg font-semibold">Sales source analysis</h2><p className="mb-3 text-sm text-slate-500">Mature cohort · contribution before ads and overhead. Unverified orders excluded from revenue.</p><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left">{["Source","Shipped","Verified delivered","Verified returns","Revenue","Contribution"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{mature.sources.map((s,i)=><tr key={i} className="border-b">{[s.name,count(s.shipped),count(s.delivered),count(s.returned),money(s.revenue),money(s.contribution)].map((v,j)=><td key={j} className="p-2">{v}</td>)}</tr>)}</tbody></table></div></section>
  <section className={panel}><h2 className="text-lg font-semibold">What to do for best results</h2><ol className="mt-3 list-decimal space-y-3 pl-5 text-sm">{actions.map(a=><li key={a}>{a}</li>)}</ol><p className="mt-4 text-xs text-slate-500">Read-only engine. No ad or budget changes are made automatically. CPA threshold is a business-wide estimate using separate received and shipment cohorts; it is not an attribution or cash-flow forecast. Fixed costs are extrapolated, and seasonality, stock constraints and future price changes are not modeled.</p></section>
 </main>;
}
