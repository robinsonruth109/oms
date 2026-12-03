import { createHash, timingSafeEqual, createHmac } from "node:crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { decryptSecret } from "@/lib/shop-settings-crypto";
import { metaGraphVersion } from "@/lib/meta-ads/client";

export async function inboxSession(admin=false) {
 const s=await getServerSession(authOptions);
 if(!s?.user||!(admin?["ADMIN"]:["ADMIN","AGENT","NOTE_AGENT"]).includes(s.user.role))return null;
 return s;
}
export const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
export const same=(a:string,b:string)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)};
export function signValid(raw:string,secret:string,signature:string){return same("sha256="+createHmac("sha256",secret).update(raw).digest("hex"),signature)}
export function channelToken(c:{tokenEncrypted:string;tokenIv:string;tokenTag:string}){return decryptSecret({encrypted:c.tokenEncrypted,iv:c.tokenIv,tag:c.tokenTag})}
export async function graph(path:string,token:string,params:Record<string,string>={},method="GET",body?:unknown) {
 const url=new URL("https://graph.facebook.com/"+metaGraphVersion()+"/"+path);
 for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const response=await fetch(url,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(15000)});
 const data=await response.json();
 if(!response.ok||data.error)throw Error("Meta request rejected. Check permissions, token and messaging window (code "+String(data.error?.code||response.status)+").");
 return data;
}
export function clean(v:unknown,max=191){return typeof v==="string"?v.trim().slice(0,max):""}
export async function getConfig(){ const { prisma } = await import("@/lib/prisma");
return prisma.socialInboxConfig.findUnique({where:{id:"default"}})}
export function appSecret(config:{appSecret:string}){return decryptSecret(JSON.parse(config.appSecret))}
export async function activeConversation(id:string){ const { prisma } = await import("@/lib/prisma");
return prisma.socialInboxConversation.findFirst({where:{id,channel:{enabled:true}},include:{channel:true}})}
export const openWindow=(date:Date|null)=>!!date&&Date.now()-date.getTime()<24*60*60*1000;
