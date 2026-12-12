import "server-only";
import {getServerSession} from "next-auth";
import {authOptions} from "@/lib/auth";
import {createProductMediaDownloadUrl} from "@/lib/product-media-storage";
import {isSignatureRole,type SignatureRole} from "./signature-types";
export async function getSignatureAdmin(){
  const session=await getServerSession(authOptions);
  if(session?.user?.role!=="ADMIN"||!session.user.id)return null;
  const {prisma}=await import("@/lib/prisma");
  const u=await prisma.user.findUnique({where:{id:session.user.id},select:{id:true,role:true,status:true}});
  return u?.role==="ADMIN"&&u.status?u.id:null;
}
export function scopeForRole(role:SignatureRole,userId:string){
  return role==="CMO"||role==="PROPRIETOR"?"company":userId;
}
export async function getSignatureMetadata(userId:string){
  const {prisma}=await import("@/lib/prisma");
  const rows=await prisma.hrSignatureAsset.findMany({where:{OR:[{scope:"company",role:{in:["CMO","PROPRIETOR"]}},...(userId?[{scope:userId,role:{in:["EMPLOYEE","WITNESS"]}}]:[])]},select:{role:true,signerName:true,version:true,updatedAt:true}});
  return rows.filter(r=>isSignatureRole(r.role)).map(r=>({...r,updatedAt:r.updatedAt.toISOString()}));
}
export function validSignatureKey(key:string){
  return /^hr-branding\/signatures\/[a-f0-9-]{36}\.png$/.test(key);
}
export async function readSignatureImage(key:string){
  if(!validSignatureKey(key))throw new Error("Invalid signature storage key");
  const response=await fetch(createProductMediaDownloadUrl(key,120),{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!response.ok||Number(response.headers.get("content-length")||0)>1024*1024)throw new Error("Signature image unavailable");
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length<24||bytes.length>1024*1024||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error("Invalid signature image");
  return "data:image/png;base64,"+bytes.toString("base64");
}
