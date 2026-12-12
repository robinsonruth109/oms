import {NextRequest,NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {createCanvas,loadImage} from "@napi-rs/canvas";
import {PNG} from "pdf-lib/cjs/utils/png";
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
    if(bytes.length<33||bytes.toString("ascii",12,16)!=="IHDR"||bytes.readUInt32BE(8)!==13||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return fail("Invalid PNG.");
    const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
    if(!width||!height||width>4000||height>4000||width*height>4000000)return fail("Signature image dimensions are too large.");
    // Native decoding can reject some valid PNG encodings. Fall back to the existing PDF library decoder.
    const image=await loadImage(bytes).catch(()=>null);
    const scale=Math.min(1,1000/width,400/height);
    const canvas=createCanvas(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
    const ctx=canvas.getContext("2d");
    if(image){
      if(image.width!==width||image.height!==height)return fail("Invalid PNG dimensions.");
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
    }else{
      try{
        const png=PNG.load(Uint8Array.from(bytes));
        if(png.width!==width||png.height!==height||png.rgbChannel.length!==width*height*3||png.alphaChannel&&png.alphaChannel.length!==width*height)throw new Error("Invalid PNG dimensions");
        const source=createCanvas(width,height), sourceCtx=source.getContext("2d");
        const pixels=sourceCtx.createImageData(width,height);
        for(let i=0;i<width*height;i++){
          pixels.data[i*4]=png.rgbChannel[i*3];
          pixels.data[i*4+1]=png.rgbChannel[i*3+1];
          pixels.data[i*4+2]=png.rgbChannel[i*3+2];
          pixels.data[i*4+3]=png.alphaChannel?.[i]??255;
        }
        sourceCtx.putImageData(pixels,0,0);
        ctx.drawImage(source,0,0,canvas.width,canvas.height);
      }catch{return fail("Unable to decode PNG. Re-export the original image as a standard PNG and try again.");}
    }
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
