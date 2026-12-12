import { publicAppUrl } from "@/lib/public-app-url";
import {NextRequest,NextResponse} from "next/server";
import {randomBytes,createHash} from "node:crypto";
import {getSignatureAdmin} from "@/lib/recruitment/signature-storage";
import {oauthClient,gmailRedirectUri,GMAIL_SCOPE} from "@/lib/hr-email/oauth";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
  const admin=await getSignatureAdmin();if(!admin)return new NextResponse("Forbidden",{status:403});
  try{
    const client=await oauthClient(),state=randomBytes(32).toString("base64url"),verifier=randomBytes(48).toString("base64url");
    const url=new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search=new URLSearchParams({client_id:client.client_id,redirect_uri:gmailRedirectUri(request.nextUrl.origin),response_type:"code",scope:"openid email "+GMAIL_SCOPE,access_type:"offline",prompt:"consent select_account",state,code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"}).toString();
    const response=NextResponse.redirect(url);
    response.cookies.set("hr_email_oauth",Buffer.from(JSON.stringify({state,verifier,admin,clientId:client.client_id})).toString("base64url"),{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/api/admin/hr-email/callback",maxAge:600});
    return response;
  }catch{return NextResponse.redirect(publicAppUrl("/dashboard/shop-settings?hrEmail=configuration_required", request.nextUrl.origin));}
}
