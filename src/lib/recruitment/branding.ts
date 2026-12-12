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
// Trim only the rendered copy: preserve the original object in the bucket.
async function trimLogoForDisplay(data: string | null): Promise<string | null> {
  if (!data) return null;
  try {
    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const image = await loadImage(Buffer.from(data.slice("data:image/png;base64,".length), "base64"));
    const w = image.width, h = image.height;
    if (!w || !h || w * h > 4000000) return data;
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const corners = [0, (w-1)*4, (h-1)*w*4, (w*h-1)*4];
    const transparent = corners.every(i => pixels[i+3] < 24);
    const white = corners.every(i => pixels[i+3] > 245 && pixels[i] > 245 && pixels[i+1] > 245 && pixels[i+2] > 245);
    if (!transparent && !white) return data;
    let l=w, t=h, r=-1, b=-1;
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const i=(y*w+x)*4;
      if (pixels[i+3] < 24 || (!transparent && pixels[i]>245 && pixels[i+1]>245 && pixels[i+2]>245)) continue;
      l=Math.min(l,x); t=Math.min(t,y); r=Math.max(r,x); b=Math.max(b,y);
    }
    if(r<l || b<t) return data;
    const pad=Math.max(2,Math.round(Math.min(r-l+1,b-t+1)*0.03));
    l=Math.max(0,l-pad); t=Math.max(0,t-pad); r=Math.min(w-1,r+pad); b=Math.min(h-1,b+pad);
    if ((r-l+1)*(b-t+1) > w*h*0.95) return data;
    const trimmed=createCanvas(r-l+1,b-t+1);
    trimmed.getContext("2d").drawImage(canvas,l,t,r-l+1,b-t+1,0,0,r-l+1,b-t+1);
    return "data:image/png;base64,"+trimmed.toBuffer("image/png").toString("base64");
  } catch { return data; }
}
export async function getDocumentBranding(): Promise<DocumentBrandingConfig> {
  const { prisma } = await import("@/lib/prisma");
  const row=await prisma.documentBranding.findUnique({where:{id:"default"}});
  if(!row) return {...DEFAULT_BRANDING};
  const logoData=row.logoObjectKey ? await readBrandingLogo(row.logoObjectKey) : row.logoData && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(row.logoData) ? row.logoData : null;
  const watermarkType = row.watermarkType === "TEXT" || row.watermarkType === "LOGO" ? row.watermarkType : "MIXED";
  return {logoData:await trimLogoForDisplay(logoData),useLogo:row.useLogo,watermarkEnabled:row.watermarkEnabled,watermarkType};
}
