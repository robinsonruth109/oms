import { NextRequest, NextResponse } from "next/server";
import { inboxSession, activeConversation, channelToken, graph, hash, clean, openWindow } from "@/lib/social-inbox";
import { createProductMediaDownloadUrl } from "@/lib/product-media-storage";
import { createManualOrder } from "@/app/dashboard/orders/actions";
import { getBangladeshDateInputValue } from "@/lib/bangladesh-time";
import { isValidBangladeshMobile, normalizeBangladeshPhone } from "@/lib/phone-normalization";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const fail=(message:string,status=400)=>NextResponse.json({ok:false,message},{status});
export async function GET(req:NextRequest){
 if(!await inboxSession())return fail("Forbidden",403);
 const { prisma } = await import("@/lib/prisma");
 const q=req.nextUrl.searchParams,id=q.get("id");
 if(q.get("mode")==="options"){
 const [channels,couriers]=await Promise.all([prisma.socialInboxChannel.findMany({where:{enabled:true},select:{id:true,platform:true,name:true}}),prisma.courier.findMany({where:{status:true},select:{slug:true,name:true}})]);
 return NextResponse.json({ok:true,channels,couriers,today:getBangladeshDateInputValue()});
 }
 if(q.get("mode")==="products"){
 const term=clean(q.get("q"),100);
 const products=await prisma.product.findMany({where:{status:true,...(term?{OR:[{sku:{contains:term}},{name:{contains:term}},{parent:{sku:{contains:term}}}]}:{})},select:{id:true,sku:true,name:true,sellingPrice:true,media:{where:{kind:"IMAGE"},select:{id:true,originalFileName:true},orderBy:[{isPrimary:"desc"},{sortOrder:"asc"}],take:8}},take:25,orderBy:{sku:"asc"}});
 return NextResponse.json({ok:true,products:products.map(p=>({...p,sellingPrice:Number(p.sellingPrice)}))});
 }
 if(id){
 const c=await activeConversation(id);if(!c)return fail("Conversation unavailable",404);
 const [messages,orders]=await Promise.all([prisma.socialInboxMessage.findMany({where:{conversationId:id},orderBy:[{createdAt:"desc"},{id:"desc"}],take:100}),c.phone?prisma.order.findMany({where:{phone:c.phone,pageId:c.channel.pageId},select:{id:true,invoiceId:true,totalAmount:true,orderStatus:true,createdAt:true},orderBy:{createdAt:"desc"},take:10}):[]]);
 return NextResponse.json({ok:true,conversation:{id:c.id,name:c.name,phone:c.phone,address:c.address,status:c.status,unread:c.unread,kind:c.kind,platform:c.channel.platform,channelName:c.channel.name,externalId:c.externalId,canReply:c.kind==="COMMENT"||openWindow(c.lastInboundAt)},messages:messages.reverse(),orders:orders.map(o=>({...o,totalAmount:Number(o.totalAmount)}))});
 }
 const kind=q.get("kind")==="COMMENT"?"COMMENT":"DM",platform=q.get("platform"),channel=q.get("channel"),status=q.get("status"),search=clean(q.get("q"),100);
 const where={kind,channel:{enabled:true,...(platform==="FACEBOOK"||platform==="INSTAGRAM"?{platform}:{})},...(channel?{channelId:channel}:{}),...(status==="UNREAD"?{unread:true,status:{in:["OPEN","ORDERED","FOLLOW_UP"]}}:status==="READ"?{unread:false,status:{in:["OPEN","ORDERED","FOLLOW_UP"]}}:status&&["SPAM","ORDERED","TRASH","FOLLOW_UP","OPEN"].includes(status)?{status}:{status:{in:["OPEN","ORDERED","FOLLOW_UP"]}}),...(search?{OR:[{name:{contains:search}},{phone:{contains:search}},{preview:{contains:search}},{externalId:{contains:search}}]}:{})};
 const page=Math.max(0,Math.min(1000,Number(q.get("page"))||0));
 const [rows,total]=await Promise.all([prisma.socialInboxConversation.findMany({where,select:{id:true,name:true,preview:true,status:true,unread:true,lastActivity:true,kind:true,channel:{select:{name:true,platform:true}}},orderBy:[{unread:"desc"},{lastActivity:"desc"}],take:50,skip:Math.floor(page)*50}),prisma.socialInboxConversation.count({where})]);
 return NextResponse.json({ok:true,rows,total});
}
export async function POST(req:NextRequest){
 const session=await inboxSession();if(!session)return fail("Forbidden",403);
 const { prisma } = await import("@/lib/prisma");
 if(req.headers.get("origin")&&req.headers.get("origin")!==new URL(process.env.NEXTAUTH_URL||req.url).origin)return fail("Invalid origin",403);
 try{
 const b=await req.json(),c=await activeConversation(clean(b.id));if(!c)return fail("Conversation unavailable",404);
 const actor=clean(session.user.name||session.user.username)||"OMS Agent";
 if(b.action==="read"){await prisma.socialInboxConversation.update({where:{id:c.id},data:{unread:b.unread===true}});return NextResponse.json({ok:true});}
 if(b.action==="status"){if(!["OPEN","SPAM","ORDERED","TRASH","FOLLOW_UP"].includes(b.status))return fail("Invalid status");await prisma.socialInboxConversation.update({where:{id:c.id},data:{status:b.status}});return NextResponse.json({ok:true});}
 if(b.action==="contact"){const phone=normalizeBangladeshPhone(clean(b.phone)),name=clean(b.name),address=clean(b.address,2000);if(phone&&!isValidBangladeshMobile(phone))return fail("Invalid Bangladesh phone.");await prisma.socialInboxConversation.update({where:{id:c.id},data:{name:name||c.name,phone:phone||null,address:address||null}});return NextResponse.json({ok:true});}
 if(b.action==="productImage"){
 if(c.kind!=="DM"||!openWindow(c.lastInboundAt))return fail("Active DM reply window required.");
 const media=await prisma.productMedia.findFirst({where:{id:clean(b.mediaId),kind:"IMAGE",product:{status:true}},select:{id:true,objectKey:true,product:{select:{name:true,sku:true}}}});
 if(!media)return fail("Product image not available.");
 const result=await graph(c.channel.externalId+"/messages",channelToken(c.channel),{},"POST",{recipient:{id:c.externalId},message:{attachment:{type:"image",payload:{url:createProductMediaDownloadUrl(media.objectKey,1800),is_reusable:false}}},...(c.channel.platform==="FACEBOOK"?{messaging_type:"RESPONSE"}:{})});
 const mid=String(result.message_id||"");if(!mid)return fail("Meta did not confirm image send.");
 const text="Product image: "+media.product.sku+" — "+media.product.name;
 const key=hash(c.channelId+":"+c.kind+":"+mid);
 await prisma.socialInboxMessage.upsert({where:{dedupeKey:key},create:{conversationId:c.id,dedupeKey:key,externalId:mid,direction:"OUT",text,actor},update:{text,actor}});
 await prisma.socialInboxConversation.update({where:{id:c.id},data:{preview:text,lastActivity:new Date()}});
 return NextResponse.json({ok:true});
 }
 if(b.action==="reply"||b.action==="note"){
 const body=clean(b.text,2000),request=clean(b.requestId);
 if(!body||!request||!/^[-a-zA-Z0-9]{16,100}$/.test(request))return fail("Message and request ID required.");
 const requestKey=hash(c.id+":"+request);
 if(await prisma.socialInboxMessage.findUnique({where:{dedupeKey:requestKey}}))return NextResponse.json({ok:true});
 if(b.action==="note"){
 await prisma.socialInboxMessage.create({data:{conversationId:c.id,dedupeKey:requestKey,direction:"NOTE",text:body,actor}});
 return NextResponse.json({ok:true});
 }
 if(c.kind==="DM"&&!openWindow(c.lastInboundAt))return fail("Reply window expired. Wait for a new customer message.");
 const token=channelToken(c.channel);
 let result;
 if(c.kind==="COMMENT"){result=await graph(c.externalId+(c.channel.platform==="INSTAGRAM"?"/replies":"/comments"),token,{},"POST",{message:body});}
 else {result=await graph(c.channel.externalId+"/messages",token,{},"POST",{recipient:{id:c.externalId},message:{text:body},...(c.channel.platform==="FACEBOOK"?{messaging_type:"RESPONSE"}:{})});}
 const mid=String(result.message_id||result.id||"");
 if(!mid)return fail("Meta did not confirm delivery. Check the provider before retrying.");
 const dedupeKey=hash(c.channelId+":"+c.kind+":"+mid);
 await prisma.socialInboxMessage.upsert({where:{dedupeKey},create:{conversationId:c.id,dedupeKey,externalId:mid,direction:"OUT",text:body,actor},update:{actor}});
 await prisma.socialInboxConversation.update({where:{id:c.id},data:{preview:body,lastActivity:new Date()}});
 return NextResponse.json({ok:true});
 }
 if(b.action==="order"){
 const request=clean(b.requestId),phone=normalizeBangladeshPhone(clean(b.phone)),name=clean(b.name),address=clean(b.address,2000);
 if(!/^[-a-zA-Z0-9]{16,100}$/.test(request)||!name||!address||!isValidBangladeshMobile(phone))return fail("Name, valid phone, address and request ID required.");
 const amounts=[b.deliveryCharge,b.advance,b.discount].map(Number);if(amounts.some(v=>!Number.isFinite(v)||v<0||v>1000000))return fail("Invalid monetary amount.");
 if(!Array.isArray(b.items)||b.items.length<1||b.items.length>100)return fail("Select products.");
 const items=b.items.map((x:{productId?:unknown;quantity?:unknown})=>({productId:clean(x.productId),quantity:Number(x.quantity)}));
 if(items.some((x:{productId:string;quantity:number})=>!x.productId||!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>1000))return fail("Invalid product quantity.");
 const f=new FormData();const fields={pageId:c.channel.pageId,sourceId:c.channel.sourceId,courier:clean(b.courier),readyToShipDate:clean(b.readyDate)||getBangladeshDateInputValue(),customerName:name,address,phone,deliveryCharge:String(amounts[0]),advance:String(amounts[1]),discount:String(amounts[2]),note:clean(b.note,2000),items:JSON.stringify(items),socialRequestId:"social-"+hash(c.id+":"+request)};
 for(const [key,value] of Object.entries(fields))f.set(key,value);
 const result=await createManualOrder({success:false,message:""},f);
 if(!result.success)return fail(result.message);
 await prisma.socialInboxConversation.update({where:{id:c.id},data:{name,phone,address,status:"ORDERED"}});
 return NextResponse.json({ok:true,message:"Order saved to Ready to Ship."});
 }
 return fail("Unknown action.");
 }catch(e){return fail(e instanceof Error&&e.message.startsWith("Meta request")?e.message:"Operation failed. Check configuration or retry after refreshing.");}
}
