import {NextRequest,NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {getSignatureAdmin} from "@/lib/recruitment/signature-storage";
import {encryptSecret} from "@/lib/shop-settings-crypto";
import {getEmailConfig,gmailRedirectUri} from "@/lib/hr-email/oauth";
import {deliverHrMail} from "@/lib/hr-email/send";
export const runtime="nodejs";export const dynamic="force-dynamic";
const fail=(message:string,status=400)=>NextResponse.json({success:false,message},{status});
async function state(origin:string){
  const {prisma}=await import("@/lib/prisma");
  const c=await getEmailConfig();
  const logs=await prisma.hrEmailLog.findMany({orderBy:{createdAt:"desc"},take:30,select:{id:true,eventType:true,recipient:true,subject:true,status:true,error:true,createdAt:true}});
  return {clientId:c?.clientId||"",configured:!!(c?.clientId&&c.clientSecretEncrypted),senderEmail:c?.senderEmail||"",connected:!!(c?.senderEmail&&c.refreshEncrypted),leaveNotifications:c?.leaveNotifications??true,redirectUri:gmailRedirectUri(origin),logs};
}
export async function GET(request:NextRequest){
  if(!await getSignatureAdmin())return fail("Forbidden",403);
  return NextResponse.json({success:true,...await state(request.nextUrl.origin)},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(request:NextRequest){
  try{
    if(!await getSignatureAdmin()||request.headers.get("sec-fetch-site")==="cross-site")return fail("Forbidden",403);
    const b=await request.json(),{prisma}=await import("@/lib/prisma");
    if(b.action==="disconnect"){
      await prisma.hrEmailConfig.updateMany({where:{id:"default"},data:{senderEmail:null,refreshEncrypted:null,refreshIv:null,refreshTag:null}});
    }else if(b.action==="test"){
      const c=await getEmailConfig();if(!c?.senderEmail||!c.refreshEncrypted)return fail("Connect Gmail first.");
      const log=await prisma.hrEmailLog.create({data:{eventKey:"test:"+randomUUID(),eventType:"TEST",recipient:c.senderEmail,subject:"Trendy Deals BD — OMS email connection test"}});
      const result=await deliverHrMail(log.id,"This is a test message from your OMS HR Email Integration.");
      return NextResponse.json({success:result.status==="SENT",message:result.message,...await state(request.nextUrl.origin)});
    }else if(b.action==="save"){
      if(typeof b.leaveNotifications!=="boolean")return fail("Invalid notification setting.");
      const clientId=typeof b.clientId==="string"?b.clientId.trim():"",secret=typeof b.clientSecret==="string"?b.clientSecret.trim():"";
      const current=await getEmailConfig();
      if(clientId && (!clientId.endsWith(".apps.googleusercontent.com")||clientId.length>255||!secret&&(!current?.clientSecretEncrypted||clientId!==current.clientId)))return fail("Enter the Google web OAuth Client ID and Client Secret.");
      if(secret&&(!clientId||secret.length>512))return fail("Invalid Client Secret.");
      const enc=secret?encryptSecret(secret):null;
      const fields={leaveNotifications:b.leaveNotifications,...(clientId?{clientId}:{}),...(enc?{clientSecretEncrypted:enc.encrypted,clientSecretIv:enc.iv,clientSecretTag:enc.tag,senderEmail:null,refreshEncrypted:null,refreshIv:null,refreshTag:null}:{})};
      await prisma.hrEmailConfig.upsert({where:{id:"default"},create:{id:"default",...fields},update:fields});
    }else return fail("Invalid action.");
    return NextResponse.json({success:true,...await state(request.nextUrl.origin)});
  }catch{return fail("Unable to update email settings.",500);}
}
