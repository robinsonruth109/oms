import {NextRequest,NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {createCanvas,loadImage} from "@napi-rs/canvas";
import {uploadProductMediaObject,deleteProductMediaObject,productMediaStorageConfigured} from "@/lib/product-media-storage";
import {getSignatureAdmin,getSignatureMetadata,scopeForRole,validSignatureKey} from "@/lib/recruitment/signature-storage";
import {isSignatureRole} from "@/lib/recruitment/signature-types";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const MAX=1024*1024;
const fail=(message:string,status=400)=>NextResponse.json({success:false,message},{status});
export async function GET(request:NextRequest){
  try{
    if(!await getSignatureAdmin())return fail("Forbidden",403);
    const userId=request.nextUrl.searchParams.get("userId")||"";
    if(userId){const {prisma}=await import("@/lib/prisma");if(!await prisma.staffEmploymentProfile.findUnique({where:{userId},select:{id:true}}))return fail("Staff record not found",404);}
    return NextResponse.json({success:true,assets:await getSignatureMetadata(userId)},{headers:{"Cache-Control":"no-store"}});
  }catch{return fail("Unable to load signature settings.",500);}
}
export async function POST(request:NextRequest){
  try{
    const admin=await getSignatureAdmin();if(!admin)return fail("Forbidden",403);
    if(request.headers.get("sec-fetch-site")==="cross-site")return fail("Forbidden",403);
    if(!request.headers.get("content-type")?.startsWith("multipart/form-data"))return fail("Expected multipart form",415);
    if(Number(request.headers.get("content-length")||0)>MAX+65536)return fail("PNG must be 1 MB or smaller",413);
    const form=await request.formData(), role=form.get("role"), userId=String(form.get("userId")||"");
    if(!isSignatureRole(role))return fail("Invalid signature role");
    const company=role==="CMO"||role==="PROPRIETOR";
    if(company&&userId||!company&&!userId)return fail("Invalid signature scope");
    const {prisma}=await import("@/lib/prisma");
    const staff=company?null:await prisma.staffEmploymentProfile.findUnique({where:{userId},include:{user:{select:{name:true}}}});
    if(!company&&!staff)return fail("Staff record not found",404);
    const scope=scopeForRole(role,userId);
    const previous=await prisma.hrSignatureAsset.findUnique({where:{scope_role:{scope,role}}});
    if(form.get("remove")==="true"){
      if(previous)await prisma.hrSignatureAsset.deleteMany({where:{id:previous.id,version:previous.version}});
      if(previous&&validSignatureKey(previous.objectKey))await deleteProductMediaObject(previous.objectKey).catch(()=>console.warn("Signature object cleanup failed"));
      return NextResponse.json({success:true,assets:await getSignatureMetadata(userId)});
    }
    if(form.get("authorized")!=="true")return fail("Confirm that the signer authorized storage of this signature.");
    const signerName=role==="CMO"?"Abdullah Al Sabbir":role==="PROPRIETOR"?"Abdullah Al Azad":role==="EMPLOYEE"?staff!.user.name:String(form.get("signerName")||"").trim();
    if(!signerName||signerName.length>191)return fail("Enter the witness name.");
    const file=form.get("file");
    if(!(file instanceof File)||file.type!=="image/png"||!file.size||file.size>MAX)return fail("Choose a PNG file, up to 1 MB.");
    const bytes=Buffer.from(await file.arrayBuffer());
    if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return fail("Invalid PNG.");
    const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
    if(!width||!height||width>4000||height>4000||width*height>4000000)return fail("Signature image dimensions are too large.");
    const image=await loadImage(bytes).catch(()=>null);if(!image)return fail("Unable to decode PNG.");
    const scale=Math.min(1,1000/image.width,400/image.height);
    const canvas=createCanvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
    canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
    const normalized=canvas.toBuffer("image/png");if(normalized.length>MAX)return fail("Processed signature exceeds 1 MB.");
    if(!productMediaStorageConfigured())return fail("Private bucket is not configured.",503);
    const version=randomUUID(),objectKey="hr-branding/signatures/"+version+".png";
    await uploadProductMediaObject({objectKey,body:new Uint8Array(normalized),contentType:"image/png",contentLength:normalized.length});
    const fields={signerName,objectKey,version,uploadedByUserId:admin};
    await prisma.hrSignatureAsset.upsert({where:{scope_role:{scope,role}},create:{scope,role,...fields},update:fields});
    if(previous&&validSignatureKey(previous.objectKey))await deleteProductMediaObject(previous.objectKey).catch(()=>console.warn("Signature object cleanup failed"));
    return NextResponse.json({success:true,assets:await getSignatureMetadata(userId)},{headers:{"Cache-Control":"no-store"}});
  }catch(error){console.error("HR signature update failed",error instanceof Error?error.name:"unknown");return fail("Unable to save signature.",500);}
}
