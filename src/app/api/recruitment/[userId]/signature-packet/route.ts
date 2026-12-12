import {NextRequest,NextResponse} from "next/server";
import {createHash} from "node:crypto";
import {getSignatureAdmin,scopeForRole,readSignatureImage} from "@/lib/recruitment/signature-storage";
import {isSignatureRole,type SignatureImages} from "@/lib/recruitment/signature-types";
import {loadEmploymentPdfProfile} from "@/lib/recruitment/server";
import {createPermanentPacket,createProbationPacket} from "@/lib/recruitment/pdf";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const fail=(message:string,status=400)=>NextResponse.json({success:false,message},{status});
export async function POST(request:NextRequest,context:{params:Promise<{userId:string}>}){
  try{
    const admin=await getSignatureAdmin();if(!admin)return fail("Forbidden",403);
    if(request.headers.get("sec-fetch-site")==="cross-site")return fail("Forbidden",403);
    const {userId}=await context.params;
    const body=await request.json();
    const packet=body.packet;
    const consent=typeof body.consentReference==="string"?body.consentReference.trim():"";
    if(body.confirmed!==true||!consent||consent.length>2000)return fail("Confirm authorization from every selected signer for this exact packet and provide a consent reference.");
    if(!["PERMANENT","PROBATION"].includes(packet)||!Array.isArray(body.selected)||!body.selected.length||body.selected.length>4)return fail("Choose a valid packet and signatures.");
    const {prisma}=await import("@/lib/prisma");
    const record=await prisma.staffEmploymentProfile.findUnique({where:{userId},select:{employmentStatus:true,probationRequired:true}});
    if(!record||packet==="PERMANENT"&&record.employmentStatus!=="PERMANENT"||packet==="PROBATION"&&(record.employmentStatus!=="PROBATION"||!record.probationRequired))return fail("Packet is not available for this employment stage.",409);
    const profile=await loadEmploymentPdfProfile(userId);if(!profile)return fail("Staff record not found",404);
    const images:SignatureImages={};
    const audit:Array<{role:string;name:string;version:string;imageSha256:string}>=[];
    for(const item of body.selected){
      if(!isSignatureRole(item?.role)||typeof item.version!=="string"||images[item.role])return fail("Invalid signature selection.");
      const role=item.role;
      const asset=await prisma.hrSignatureAsset.findUnique({where:{scope_role:{scope:scopeForRole(role,userId),role}}});
      if(!asset||asset.version!==item.version)return fail("Signature was replaced or removed. Reload and review again.",409);
      const data=await readSignatureImage(asset.objectKey);
      images[role]={data,name:asset.signerName};
      audit.push({role,name:asset.signerName,version:asset.version,imageSha256:createHash("sha256").update(data).digest("hex")});
    }
    const bytes=Buffer.from(packet==="PERMANENT"?await createPermanentPacket(profile,images):await createProbationPacket(profile,images));
    await prisma.hrSignatureIssue.create({data:{staffUserId:userId,packetType:packet,signaturesJson:JSON.stringify(audit),consentReference:consent,pdfSha256:createHash("sha256").update(bytes).digest("hex"),issuedByUserId:admin}});
    return new NextResponse(bytes,{headers:{"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=hr-signature-copy.pdf","Cache-Control":"no-store"}});
  }catch(error){console.error("HR signed image packet generation failed",error instanceof Error?error.name:"unknown");return fail("Unable to generate authorized signature-image copy.",500);}
}
