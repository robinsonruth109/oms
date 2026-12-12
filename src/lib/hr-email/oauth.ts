import { publicAppUrl } from "@/lib/public-app-url";
import "server-only";
import {decryptSecret,encryptSecret} from "@/lib/shop-settings-crypto";
export const GMAIL_SCOPE="https://www.googleapis.com/auth/gmail.send";
export function gmailRedirectUri(origin:string){
  return publicAppUrl("/api/admin/hr-email/callback", origin).toString();
}
export async function getEmailConfig(){
  const {prisma}=await import("@/lib/prisma");
  return prisma.hrEmailConfig.findUnique({where:{id:"default"}});
}
export async function oauthClient(){
  const c=await getEmailConfig();
  if(!c?.clientId||!c.clientSecretEncrypted||!c.clientSecretIv||!c.clientSecretTag)throw new Error("Configure Google OAuth client first.");
  return {client_id:c.clientId,client_secret:decryptSecret({encrypted:c.clientSecretEncrypted,iv:c.clientSecretIv,tag:c.clientSecretTag})};
}
export async function tokenRequest(params:Record<string,string>){
  const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams(params),cache:"no-store",signal:AbortSignal.timeout(12000)});
  const j=await r.json();
  if(!r.ok||typeof j.access_token!=="string")throw new Error("Google authorization failed. Reconnect Gmail.");
  return j as {access_token:string;refresh_token?:string;scope?:string};
}
export async function senderToken(){
  const c=await getEmailConfig();
  if(!c?.senderEmail||!c.refreshEncrypted||!c.refreshIv||!c.refreshTag)throw new Error("Gmail is not connected.");
  const refresh_token=decryptSecret({encrypted:c.refreshEncrypted,iv:c.refreshIv,tag:c.refreshTag});
  const token=await tokenRequest({...await oauthClient(),refresh_token,grant_type:"refresh_token"});
  return {email:c.senderEmail,accessToken:token.access_token};
}
export async function saveSender(email:string,refresh:string,clientId:string){
  const enc=encryptSecret(refresh);
  const {prisma}=await import("@/lib/prisma");
  const updated=await prisma.hrEmailConfig.updateMany({where:{id:"default",clientId},data:{senderEmail:email,refreshEncrypted:enc.encrypted,refreshIv:enc.iv,refreshTag:enc.tag}});
  if(!updated.count)throw new Error("Google client configuration changed.");
}
