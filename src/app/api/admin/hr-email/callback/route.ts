import { publicAppUrl } from "@/lib/public-app-url";
import {NextRequest,NextResponse} from "next/server";
import {getSignatureAdmin} from "@/lib/recruitment/signature-storage";
import {oauthClient,gmailRedirectUri,GMAIL_SCOPE,tokenRequest,saveSender} from "@/lib/hr-email/oauth";
import {validHrEmail} from "@/lib/hr-email/address";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
  function done(result:string){const r=NextResponse.redirect(publicAppUrl("/dashboard/shop-settings?hrEmail="+result, request.nextUrl.origin));r.cookies.set("hr_email_oauth","",{path:"/api/admin/hr-email/callback",maxAge:0,httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax"});return r;}
  try{
    const admin=await getSignatureAdmin(),raw=request.cookies.get("hr_email_oauth")?.value;
    if(!admin||!raw)return done("authorization_failed");
    const saved=JSON.parse(Buffer.from(raw,"base64url").toString("utf8"));
    const code=request.nextUrl.searchParams.get("code"),state=request.nextUrl.searchParams.get("state");
    if(!code||!state||saved.state!==state||saved.admin!==admin||typeof saved.verifier!=="string")return done("authorization_failed");
    const client=await oauthClient();if(client.client_id!==saved.clientId)return done("configuration_changed");
    const token=await tokenRequest({...client,code,code_verifier:saved.verifier,redirect_uri:gmailRedirectUri(request.nextUrl.origin),grant_type:"authorization_code"});
    if(!token.refresh_token||!token.scope?.split(" ").includes(GMAIL_SCOPE))return done("permission_required");
    const r=await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{Authorization:"Bearer "+token.access_token},cache:"no-store",signal:AbortSignal.timeout(10000)});
    const me=await r.json();if(!r.ok||me.email_verified!==true||!validHrEmail(me.email))return done("email_unverified");
    await saveSender(me.email,token.refresh_token,client.client_id);
    return done("connected");
  }catch{return done("authorization_failed");}
}
