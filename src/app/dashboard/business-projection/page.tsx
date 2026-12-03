import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { bangladeshDateStartUtc, bangladeshDateEndUtc, getBangladeshDateInputValue } from "@/lib/bangladesh-time";
import { getProfitSnapshot } from "../profit-margin/report";
import { readCampaignStatus } from "@/lib/business-projection/meta-status";
import ProjectionDashboard from "./projection-dashboard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const count = (n: number) => Math.round(n).toLocaleString("en-BD");
const ratio = (a: number,b: number) => b > 0 ? a/b : 0;
const shift = (d: string,n: number) => { const t = new Date(d+"T00:00:00Z"); t.setUTCDate(t.getUTCDate()+n); return t.toISOString().slice(0,10); };
const range = (from: string,to: string) => ({gte:bangladeshDateStartUtc(from),lte:bangladeshDateEndUtc(to)});
type Campaign = { key:string; name:string; account:string; status:string; activeAds:number; spend:number; purchases:number; spend7:number; purchases7:number; mapped:boolean; valid:boolean; fresh:boolean };
type Ranked = Campaign & { cpa:number|null; cpa7:number|null; group:string; action:string };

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
 const ready = mature.shipped>=30 && coverage>=0.6 && mature.verifiedDelivered>0 && recent.shipped>0;
 const provisional = mature.missingCosts>0 || recent.missingCosts>0 || mature.unsupportedCurrencies.length>0 || recent.unsupportedCurrencies.length>0 || coverage<.9;
 const enabledAccounts=accounts.filter(a=>a.enabled && a.connection.status);
 const incompleteAds=enabledAccounts.length===0 || accounts.some((a,i)=>a.enabled&&a.connection.status&&(!status[i].ok||!a.lastSyncAt||a.lastSyncAt<bangladeshDateStartUtc(shift(today,-2))||/FAIL|ERROR/i.test(a.lastSyncStatus||"")));
 const contribution = mature.revenue-mature.cogs-mature.deliveryCost-mature.returnCost;
 const breakEven = ready && !provisional && !incompleteAds && matureReceived>0 ? Math.max(0,contribution/mature.verified*Math.min(1,mature.shipped/matureReceived)) : null;
 const campaigns = new Map<string,Campaign>();
 const seven = shift(today,-7);
 const trendMap = new Map<string,{day:string;spend:number;purchases:number}>(Array.from({length:30},(_,i)=>{const day=shift(recentFrom,i);return [day,{day,spend:0,purchases:0}] as const;}));
 accounts.forEach((a,i)=>{
  const live=status[i];
  const fresh=!!a.lastSyncAt && a.lastSyncAt.getTime()>=bangladeshDateStartUtc(shift(today,-2)).getTime() && !/FAIL|ERROR/i.test(a.lastSyncStatus||"");
  const liveById=new Map(live.campaigns.map(c=>[c.id,c]));
  for(const c of a.campaigns){
   const l=liveById.get(c.metaCampaignId);
   campaigns.set(c.id,{key:c.id,name:l?.name||c.campaignName,account:a.name,status:!a.enabled||!a.connection.status?"OMS_DISABLED":l?.status||(live.ok?"NOT_FOUND":"UNVERIFIED"),activeAds:l?.activeAds||0,spend:0,purchases:0,spend7:0,purchases7:0,mapped:!!c.mapping,valid:true,fresh});
   liveById.delete(c.metaCampaignId);
  }
  for(const l of liveById.values()) {const key=a.id+":"+l.id;campaigns.set(key,{key,name:l.name,account:a.name,status:l.status,activeAds:l.activeAds,spend:0,purchases:0,spend7:0,purchases7:0,mapped:false,valid:true,fresh});}
 });
 for(const s of spends) {
  const c=campaigns.get(s.campaignId);if(!c)continue;
  const currency=s.currency.toUpperCase(), d=getBangladeshDateInputValue(s.spendDate), r=rateMap.get(d);
  const fx=["BDT","TK","TAKA"].includes(currency)?1:currency==="USD"?(r&&r.usd>0&&r.bdt>0?r.bdt/r.usd:fallback):null;
  const p=Number(s.metaPurchases);const t=trendMap.get(d);if(t)t.purchases+=p;
  if(fx===null){c.valid=false;c.purchases+=p;if(d>=seven)c.purchases7+=p;continue;}
  const v=Number(s.amountSpent)*fx;if(t)t.spend+=v;
  c.spend+=v;c.purchases+=p;if(d>=seven){c.spend7+=v;c.purchases7+=p;}
 }
 const peerCPAs=[...campaigns.values()].filter(c=>c.status==="ACTIVE"&&c.activeAds>0&&c.valid&&c.fresh&&c.purchases>=10&&c.spend>0).map(c=>c.spend/c.purchases).sort((a,b)=>a-b);
 const peerMedian=peerCPAs.length>=5?(peerCPAs[Math.floor((peerCPAs.length-1)/2)]+peerCPAs[Math.ceil((peerCPAs.length-1)/2)])/2:null;
 const financialTarget=breakEven!==null&&breakEven>0?breakEven:null;
 const relative=financialTarget===null;
 const benchmark=financialTarget??peerMedian;
 const ranked:Ranked[] = [...campaigns.values()].map(c=>{
  const cpa=c.purchases>0?c.spend/c.purchases:null,cpa7=c.purchases7>0?c.spend7/c.purchases7:null;
  let group="Monitor / insufficient data",action="Collect more purchase data; check tracking and product mapping.";
  if(c.status==="UNVERIFIED"||c.status==="UNKNOWN"||c.status==="NOT_FOUND"){group="Status unverified";action="Check Meta connection and permissions; do not scale.";}
  else if(c.status!=="ACTIVE"||c.activeAds===0){group="Inactive / no active ads";action="No scaling recommendation. Review before restarting.";}
  else if(!c.fresh||!c.valid||benchmark===null||benchmark<=0||(!relative&&!c.mapped)){action="Refresh insights, verify currency and product mapping, and establish a CPA benchmark.";}
  else if(c.spend>0&&c.spend7>0&&c.purchases>=10&&cpa!==null&&cpa<=benchmark*0.7&&cpa7!==null&&c.purchases7>=3&&cpa7<=benchmark){group="Performing ads";action=relative?"Lower CPA than peers; verify product margin before considering any budget increase.":"Consider a small budget increase; recheck CPA and delivered-order margin after 3 days.";}
  else if((c.purchases>=5&&cpa!==null&&cpa>benchmark*(relative?1.3:1))||(c.purchases===0&&c.spend>=benchmark*3)||(c.purchases7>=5&&cpa7!==null&&cpa7>benchmark*(relative?1.3:1))){group="Need to upgrade ads";action="Review creative, offer, audience, landing page and purchase tracking; test changes before increasing spend.";}
  return {...c,cpa,cpa7,group,action};
 }).filter(c=>c.spend>0||c.status==="ACTIVE"||c.status==="UNVERIFIED").sort((a,b)=>b.spend-a.spend);
 
 const scenarios=[{name:"Conservative",factor:.85,adFactor:1},{name:"Expected",factor:1,adFactor:1},{name:"Growth target",factor:1.15,adFactor:1.15}].map(s=>{
  const shipped=recent.shipped/30*days*s.factor, scale=ratio(shipped,mature.verified);
  const revenue=mature.revenue*scale, cogs=mature.cogs*scale, courier=(mature.deliveryCost+mature.returnCost)*scale;
  const ads=recent.ads/30*days*s.adFactor,salary=recent.salary/30*days,operating=(recent.daily+recent.office)/30*days;
  const profit=revenue-cogs-courier-ads-salary-operating;
  return {...s,shipped,delivered:shipped*ratio(mature.verifiedDelivered,mature.verified),returned:shipped*ratio(mature.verifiedReturned,mature.verified),revenue,cogs,courier,ads,salary,operating,profit};
 });
 const expected=scenarios[1];
 const warnings:string[]=[];
 if(!ready)warnings.push("Forecast requires at least 30 mature shipments, 60% verified settlement coverage, verified deliveries and recent shipments.");
 if(mature.missingCosts>0||recent.missingCosts>0)warnings.push("Missing buying cost: "+count(mature.missingCosts)+" mature and "+count(recent.missingCosts)+" recent delivered product lines (overlapping cohorts). Reported profit may be overstated; update Product Master.");
 if(mature.unsupportedCurrencies.length||recent.unsupportedCurrencies.length)warnings.push("Unsupported ad currencies: "+[...new Set([...mature.unsupportedCurrencies,...recent.unsupportedCurrencies])].join(", ")+". Forecast excludes affected spend.");
 if(relative)warnings.push(peerMedian===null?"No reliable financial or peer CPA benchmark. Collect more purchase data.":"Financial CPA target unavailable; campaign groups use the median CPA of eligible active peers. This is relative efficiency, not profitability.");
 if(coverage<.9)warnings.push("Settlement coverage is incomplete. Verified parcels may not represent pending parcels; upload settlement files before making major budget decisions.");
 if(mature.partial>0)warnings.push(count(mature.partial)+" partial outcomes in the mature cohort. Review settlement accuracy.");
 if(enabledAccounts.length===0||accounts.some((a,i)=>a.enabled&&a.connection.status&&!status[i].ok))warnings.push("One or more enabled Meta accounts are unavailable (or none are connected). Ad recommendations and spend forecasts may be incomplete.");
 if(enabledAccounts.some(a=>!a.lastSyncAt||a.lastSyncAt<bangladeshDateStartUtc(shift(today,-2))||/FAIL|ERROR/i.test(a.lastSyncStatus||"")))warnings.push("Meta insights may be stale. Run Ads Cost Sync and reload.");
 const actions=[
  coverage<.9?"Finance: reconcile unsettled mature shipments and missing courier payments.":"Finance: maintain daily settlement reconciliation.",
  mature.missingCosts>0?"Inventory: enter missing product buying costs before trusting profit estimates.":"Inventory: check stock availability and supplier capacity against next-month shipment targets.",
  ranked.some(c=>c.group==="Performing ads")?(relative?"Marketing: compare low-CPA active campaigns; confirm product margins before increasing spend.":"Marketing: test incremental budget increases only on the verified active performing campaigns below."):"Marketing: establish reliable purchase tracking and CPA before increasing budgets.",
  ranked.some(c=>c.group==="Need to upgrade ads")?"Marketing: prioritize the upgrade list; review creatives, landing pages, audiences and offer quality.":"Marketing: monitor seven-day CPA and test new creatives regularly.",
  ratio(mature.verifiedReturned,mature.verified)>.2?"Operations: review return reasons, address verification, confirmation calls and courier performance.":"Operations: maintain confirmation and address verification; monitor return rates by source.",
  ready&&expected.profit<0?"Management: expected scenario is loss-making; reduce avoidable costs or improve contribution before expanding.":"Management: compare weekly actuals against the expected scenario; validate incremental profit before scaling."
 ];
 return <ProjectionDashboard nextFrom={nextFrom} nextTo={nextTo} recentFrom={recentFrom} recentTo={recentTo} matureFrom={matureFrom} matureTo={matureTo}
  ready={ready} provisional={provisional||incompleteAds} coverage={coverage} deliveryRate={ratio(mature.verifiedDelivered,mature.verified)} returnRate={ratio(mature.verifiedReturned,mature.verified)} received={received} shipped={recent.shipped} revenue={recent.revenue} net={recent.net} ads={recent.ads} breakEven={breakEven} benchmark={benchmark} relative={relative} scenarios={scenarios} campaigns={ranked} sources={mature.sources} warnings={warnings} actions={actions} accounts={accounts.map((a,i)=>({name:a.name,reason:status[i].reason,sync:a.lastSyncAt?getBangladeshDateInputValue(a.lastSyncAt):"Never",enabled:a.enabled&&a.connection.status}))} trend={[...trendMap.values()]}/>;
}
