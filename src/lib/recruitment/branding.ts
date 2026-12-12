import { createProductMediaDownloadUrl } from "@/lib/product-media-storage";

export type DocumentBrandingConfig = {
  logoData: string | null;
  useLogo: boolean;
  watermarkEnabled: boolean;
  watermarkType: "TEXT" | "LOGO" | "MIXED";
};
export const DEFAULT_BRANDING: DocumentBrandingConfig = {
  logoData:null,useLogo:true,watermarkEnabled:true,watermarkType:"MIXED"
};
export function isBrandingObjectKey(key:string) {
  return /^hr-branding\/logos\/[a-f0-9-]{36}\.png$/.test(key);
}
export async function readBrandingLogo(key:string): Promise<string> {
  if(!isBrandingObjectKey(key))throw new Error("Invalid branding object key.");
  const response=await fetch(createProductMediaDownloadUrl(key,120),{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error("Unable to retrieve company logo from Railway bucket (HTTP "+response.status+").");
  if(Number(response.headers.get("content-length")||0)>2*1024*1024)throw new Error("Stored logo exceeds size limit.");
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length<24||bytes.length>2*1024*1024||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error("Invalid stored logo.");
  return "data:image/png;base64,"+bytes.toString("base64");
}
export async function getDocumentBranding(): Promise<DocumentBrandingConfig> {
  const { prisma } = await import("@/lib/prisma");
  const row=await prisma.documentBranding.findUnique({where:{id:"default"}});
  if(!row) return {...DEFAULT_BRANDING};
  const logoData=row.logoObjectKey ? await readBrandingLogo(row.logoObjectKey) : row.logoData && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(row.logoData) ? row.logoData : null;
  const watermarkType = row.watermarkType === "TEXT" || row.watermarkType === "LOGO" ? row.watermarkType : "MIXED";
  return {logoData,useLogo:row.useLogo,watermarkEnabled:row.watermarkEnabled,watermarkType};
}
