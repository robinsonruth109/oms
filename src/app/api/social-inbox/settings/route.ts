import { NextRequest, NextResponse } from "next/server";
import { encryptSecret } from "@/lib/shop-settings-crypto";
import { inboxSession, clean, hash, graph, channelToken, getConfig } from "@/lib/social-inbox";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const fail=(message:string,status=400)=>NextResponse.json({ok:false,message},{status});
export async function GET(){
 if(!await inboxSession(true))return fail("Forbidden",403);
 const { prisma } = await import("@/lib/prisma");
 const [config,channels,pages,sources]=await Promise.all([
 getConfig(),prisma.socialInboxChannel.findMany({select:{id:true,platform:true,externalId:true,name:true,pageId:true,sourceId:true,enabled:true,lastWebhookAt:true,subscribedAt:true},orderBy:{name:"asc"}}),
 prisma.page.findMany({where:{status:true},select:{id:true,name:true}}),prisma.orderSource.findMany({where:{status:true},select:{id:true,name:true}})]);
 return NextResponse.json({ok:true,configured:!!config,channels,pages,sources});
}
export async function POST(req:NextRequest){
 if(!await inboxSession(true))return fail("Forbidden",403);
 const { prisma } = await import("@/lib/prisma");
 if(req.headers.get("origin")&&req.headers.get("origin")!==new URL(process.env.NEXTAUTH_URL||req.url).origin)return fail("Invalid origin",403);
 try{
 const b=await req.json();
 if(b.action==="config"){
 const secret=clean(b.appSecret,512),verify=clean(b.verifyToken,512);
 if(secret.length<16||verify.length<16)return fail("Enter app secret and a random verification token of at least 16 characters.");
 const data={appSecret:JSON.stringify(encryptSecret(secret)),verifyTokenHash:hash(verify)};
 await prisma.socialInboxConfig.upsert({where:{id:"default"},create:{id:"default",...data},update:data});
 return NextResponse.json({ok:true,message:"Webhook configuration saved."});
 }
 if(b.action==="connect"){
 const pageExternal=clean(b.externalId),token=clean(b.token,4096),pageId=clean(b.pageId),sourceId=clean(b.sourceId);
 if(!/^\d{5,30}$/.test(pageExternal)||!token||!pageId||!sourceId)return fail("Page ID, token and OMS mapping are required.");
 const [page,source]=await Promise.all([prisma.page.findFirst({where:{id:pageId,status:true}}),prisma.orderSource.findFirst({where:{id:sourceId,status:true}})]);
 if(!page||!source)return fail("Invalid OMS page or source.");
 const remote=await graph(pageExternal,token,{fields:"id,name,instagram_business_account{id,username}"});
 if(String(remote.id)!==pageExternal)return fail("Token does not match the page.");
 const identity=await graph("me",token,{fields:"id"});
 if(String(identity.id)!==pageExternal)return fail("Use this Facebook Page's access token, not a user token.");
 const encrypted=encryptSecret(token);
 const save=async(platform:string,externalId:string,name:string)=>{
 const data={name:clean(name)||externalId,pageId,sourceId,tokenEncrypted:encrypted.encrypted,tokenIv:encrypted.iv,tokenTag:encrypted.tag,enabled:true};
 return prisma.socialInboxChannel.upsert({where:{platform_externalId:{platform,externalId}},create:{platform,externalId,...data},update:data});
 };
 await save("FACEBOOK",pageExternal,remote.name);
 if(b.instagram===true&&remote.instagram_business_account?.id)await save("INSTAGRAM",String(remote.instagram_business_account.id),remote.instagram_business_account.username||remote.name);
 return NextResponse.json({ok:true,message:"Page verified and saved. Subscribe to webhooks after Meta app setup."});
 }
 const channel=await prisma.socialInboxChannel.findUnique({where:{id:clean(b.id)}});
 if(!channel)return fail("Channel not found",404);
 if(b.action==="toggle"){await prisma.socialInboxChannel.update({where:{id:channel.id},data:{enabled:b.enabled===true}});return NextResponse.json({ok:true,message:"Updated."});}
 if(b.action==="subscribe"){
 if(!channel.enabled)return fail("Enable this channel first.");
 if(!await getConfig())return fail("Save webhook configuration first.");
 const token=channelToken(channel);
 const fields=channel.platform==="FACEBOOK"?"messages,messaging_postbacks,feed":"messages,comments";
 const result=await graph(channel.externalId+"/subscribed_apps",token,{subscribed_fields:fields},"POST");
 if(result.success!==true)return fail("Meta did not confirm subscription.");
 await prisma.socialInboxChannel.update({where:{id:channel.id},data:{subscribedAt:new Date()}});
 return NextResponse.json({ok:true,message:"Meta subscription confirmed. App webhook subscriptions and permissions must also be configured."});
 }
 return fail("Unknown action");
 }catch(e){return fail(e instanceof Error&&e.message.startsWith("Meta request")?e.message:"Could not save or verify configuration. Check encryption key and Meta setup.");}
}
