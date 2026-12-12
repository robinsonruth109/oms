export type DocumentBrandingConfig = {
  logoData: string | null;
  useLogo: boolean;
  watermarkEnabled: boolean;
  watermarkType: "TEXT" | "LOGO" | "MIXED";
};
export const DEFAULT_BRANDING: DocumentBrandingConfig = {
  logoData:null,useLogo:true,watermarkEnabled:true,watermarkType:"MIXED"
};
export async function getDocumentBranding(): Promise<DocumentBrandingConfig> {
  const { prisma } = await import("@/lib/prisma");
  const row=await prisma.documentBranding.findUnique({where:{id:"default"}});
  if(!row) return {...DEFAULT_BRANDING};
  const logoData=row.logoData && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(row.logoData) ? row.logoData : null;
  const watermarkType = row.watermarkType === "TEXT" || row.watermarkType === "LOGO" ? row.watermarkType : "MIXED";
  return {logoData,useLogo:row.useLogo,watermarkEnabled:row.watermarkEnabled,watermarkType};
}
