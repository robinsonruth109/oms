import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getDocumentBranding } from "@/lib/recruitment/branding";
import { createCanvas, loadImage } from "@napi-rs/canvas";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const MAX_FILE=2*1024*1024;
const MAX_BODY=MAX_FILE+65536;
function fail(message:string,status:number){return NextResponse.json({success:false,message},{status});}
async function isAdmin(){
  const session=await getServerSession(authOptions);
  if(session?.user?.role!=="ADMIN" || !session.user.id) return false;
  const {prisma}=await import("@/lib/prisma");
  const user=await prisma.user.findUnique({where:{id:session.user.id},select:{role:true,status:true}});
  return user?.role==="ADMIN" && Boolean(user.status);
}
export async function GET(){
  try {
    if(!await isAdmin()) return fail("Forbidden",403);
    return NextResponse.json({success:true,branding:await getDocumentBranding()},{headers:{"Cache-Control":"no-store"}});
  } catch(error){console.error("Document branding load failed",error);return fail("Unable to load document branding.",500);}
}
async function normalizeLogo(file:File){
  if(file.size>MAX_FILE) throw new Error("Logo must be 2 MB or smaller.");
  if(!["image/png","image/jpeg","image/webp"].includes(file.type)) throw new Error("Choose a PNG, JPEG or WebP image.");
  const bytes=Buffer.from(await file.arrayBuffer());
  const png=bytes.length>=24 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpg=bytes.length>=3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
  const webp=bytes.length>=12 && bytes.toString("ascii",0,4)==="RIFF" && bytes.toString("ascii",8,12)==="WEBP";
  if(!(png||jpg||webp)) throw new Error("Invalid image format.");
  if(png && (bytes.readUInt32BE(16)>5000 || bytes.readUInt32BE(20)>5000)) throw new Error("Image dimensions cannot exceed 5000 pixels.");
  const image=await loadImage(bytes).catch(()=>{throw new Error("Could not decode the logo.");});
  if(!image.width||!image.height||image.width>5000||image.height>5000||image.width*image.height>16000000)throw new Error("Image dimensions are too large.");
  const scale=Math.min(1,1000/image.width,500/image.height);
  const canvas=createCanvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
  canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
  const normalized=canvas.toBuffer("image/png");
  if(normalized.length>MAX_FILE)throw new Error("Processed logo is too large.");
  return "data:image/png;base64,"+normalized.toString("base64");
}
export async function POST(request:NextRequest){
  try{
    if(!await isAdmin())return fail("Forbidden",403);
    if(request.headers.get("sec-fetch-site")==="cross-site")return fail("Forbidden",403);
    if(!request.headers.get("content-type")?.startsWith("multipart/form-data"))return fail("Invalid request",415);
    if(Number(request.headers.get("content-length")||0)>MAX_BODY)return fail("Upload is too large.",413);
    const form=await request.formData();
    const useLogo=form.get("useLogo"), watermarkEnabled=form.get("watermarkEnabled"), watermarkType=form.get("watermarkType");
    if(!["true","false"].includes(String(useLogo))||!["true","false"].includes(String(watermarkEnabled))||!["TEXT","LOGO","MIXED"].includes(String(watermarkType)))return fail("Invalid branding options.",400);
    const logo=form.get("logo");
    const remove=form.get("removeLogo")==="true";
    if(remove && logo instanceof File && logo.size)return fail("Choose either replace or remove.",400);
    let logoData:string|null|undefined;
    if(remove)logoData=null;
    else if(logo instanceof File && logo.size){
      try{logoData=await normalizeLogo(logo);}catch(error){return fail(error instanceof Error?error.message:"Invalid image.",400);}
    }
    const {prisma}=await import("@/lib/prisma");
    const settings={useLogo:useLogo==="true",watermarkEnabled:watermarkEnabled==="true",watermarkType:String(watermarkType)};
    await prisma.documentBranding.upsert({where:{id:"default"},create:{id:"default",...settings,logoData:logoData??null},update:{...settings,...(logoData!==undefined?{logoData}:{})}});
    return NextResponse.json({success:true,branding:await getDocumentBranding(),message:"Document branding saved."},{headers:{"Cache-Control":"no-store"}});
  }catch(error){console.error("Document branding update failed",error);return fail("Unable to save document branding.",500);}
}
