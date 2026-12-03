import { NextRequest, NextResponse } from "next/server";
import { getConfig, appSecret, hash, same, signValid, clean, channelToken, graph } from "@/lib/social-inbox";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(req:NextRequest){
 const q=req.nextUrl.searchParams,config=await getConfig();
 if(!config||q.get("hub.mode")!=="subscribe"||!same(hash(q.get("hub.verify_token")||""),config.verifyTokenHash))return new Response("Forbidden",{status:403});
 return new Response(q.get("hub.challenge")||"",{status:200});
}
type Event={externalId:string;name:string;kind:string;mid:string;text:string;media:{type:string;url:string}[];date:Date;direction:string};
async function ingest(channelId:string,e:Event){
 const { prisma } = await import("@/lib/prisma");
 const key=hash(channelId+":"+e.kind+":"+e.mid);
 const conversation=await prisma.socialInboxConversation.upsert({where:{channelId_kind_externalId:{channelId,kind:e.kind,externalId:e.externalId}},create:{channelId,kind:e.kind,externalId:e.externalId,name:e.name,preview:e.text||"Media message",unread:false,lastActivity:e.date},update:{}});
 const inserted=await prisma.socialInboxMessage.createMany({data:[{conversationId:conversation.id,externalId:e.mid,dedupeKey:key,direction:e.direction,text:e.text,media:e.media,createdAt:e.date}],skipDuplicates:true});
 if(!inserted.count)return;
 await prisma.socialInboxConversation.updateMany({where:{id:conversation.id,lastActivity:{lte:e.date}},data:{preview:e.text||"Media message",lastActivity:e.date,...(e.direction==="IN"?{unread:true}: {})}});
 if(e.direction==="IN")await prisma.socialInboxConversation.updateMany({where:{id:conversation.id,OR:[{lastInboundAt:null},{lastInboundAt:{lt:e.date}}]},data:{lastInboundAt:e.date}});
}
export async function POST(req:NextRequest){
 const raw=await req.text();
 if(raw.length>2_000_000)return new Response("Too large",{status:413});
 const config=await getConfig();
 if(!config||!signValid(raw,appSecret(config),req.headers.get("x-hub-signature-256")||""))return new Response("Forbidden",{status:403});
 const { prisma } = await import("@/lib/prisma");
 try{
 const payload=JSON.parse(raw),platform=payload.object==="page"?"FACEBOOK":payload.object==="instagram"?"INSTAGRAM":"";
 if(!platform)return NextResponse.json({ok:true});
 for(const entry of (Array.isArray(payload.entry)?payload.entry:[])){
 const channel=await prisma.socialInboxChannel.findFirst({where:{platform,externalId:String(entry.id),enabled:true},select:{id:true,externalId:true,tokenEncrypted:true,tokenIv:true,tokenTag:true}});
 if(!channel)continue;
 for(const m of (Array.isArray(entry.messaging)?entry.messaging:[])){
 const msg=m.message;
 if(!msg||!msg.mid||msg.is_deleted)continue;
 const echo=msg.is_echo===true;
 const person=String((echo?m.recipient?.id:m.sender?.id)||"");
 if(!person||person===channel.externalId)continue;
 const ms=Number(m.timestamp),date=Number.isFinite(ms)&&ms>0?new Date(ms):new Date();
 const media=(Array.isArray(msg.attachments)?msg.attachments:[]).flatMap((a:{type?:string;payload?:{url?:string}})=>{const url=clean(a.payload?.url,4000);return url.startsWith("https://")?[{type:clean(a.type,30),url}]:[]}).slice(0,20);
 await ingest(channel.id,{externalId:person,name:"Contact "+person,kind:"DM",mid:String(msg.mid),text:clean(msg.text,20000),media,date,direction:echo?"OUT":"IN"});
 if(!echo){const current=await prisma.socialInboxConversation.findUnique({where:{channelId_kind_externalId:{channelId:channel.id,kind:"DM",externalId:person}},select:{id:true,name:true}});if(current?.name==="Contact "+person){try{const profile=await graph(encodeURIComponent(person),channelToken(channel),{fields:platform==="INSTAGRAM"?"name,username":"first_name,last_name"});const name=clean(platform==="INSTAGRAM"?(profile.name||profile.username):[profile.first_name,profile.last_name].filter(Boolean).join(" "));if(name)await prisma.socialInboxConversation.updateMany({where:{id:current.id,name:current.name},data:{name}})}catch{/* Profile permissions vary; preserve the conversation. */}}}
 }
 for(const change of (Array.isArray(entry.changes)?entry.changes:[])){
 const v=change.value||{};
 if(platform==="FACEBOOK"&&(change.field!=="feed"||v.item!=="comment"||v.verb!=="add"))continue;
 if(platform==="INSTAGRAM"&&change.field!=="comments")continue;
 const id=String(v.comment_id||v.id||"");if(!id)continue;
 const author=String(v.from?.id||v.sender_id||"");
 if(author===channel.externalId)continue;
 const seconds=Number(v.created_time||entry.time);const date=Number.isFinite(seconds)&&seconds>0?new Date(seconds>1e12?seconds:seconds*1000):new Date();
 await ingest(channel.id,{externalId:id,name:clean(v.from?.username||v.from?.name)||"Comment "+id,kind:"COMMENT",mid:id,text:clean(v.message||v.text,20000),media:[],date,direction:"IN"});
 }
 await prisma.socialInboxChannel.update({where:{id:channel.id},data:{lastWebhookAt:new Date()}});
 }
 return NextResponse.json({ok:true});
 }catch{return new Response("Retry",{status:500});}
}
