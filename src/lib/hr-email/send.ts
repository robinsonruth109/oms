import "server-only";
import {randomUUID} from "node:crypto";
import {getEmailConfig,senderToken} from "./oauth";
import {validHrEmail} from "./address";
type Attachment={filename:string;bytes:Buffer};
const b64=(value:string|Buffer)=>Buffer.from(value).toString("base64").match(/.{1,76}/g)?.join("\r\n")||"";
function mime(input:{from:string;to:string;subject:string;body:string;attachment?:Attachment}){
  if(!validHrEmail(input.from)||!validHrEmail(input.to))throw new Error("Invalid email address");
  const boundary="hr_"+randomUUID().replaceAll("-","");
  const headers=["From: Trendy Deals BD <"+input.from+">","To: "+input.to,"Subject: =?UTF-8?B?"+Buffer.from(input.subject).toString("base64")+"?=","Date: "+new Date().toUTCString(),"Message-ID: <"+randomUUID()+"@"+input.from.split("@")[1]+">","MIME-Version: 1.0"];
  const textPart=["Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",b64(input.body)].join("\r\n");
  if(!input.attachment)return Buffer.from([...headers,textPart].join("\r\n")).toString("base64url");
  if(input.attachment.bytes.length>18*1024*1024)throw new Error("PDF is too large for email.");
  const name=input.attachment.filename.replace(/[^A-Za-z0-9_.-]/g,"_");
  return Buffer.from([...headers,'Content-Type: multipart/mixed; boundary="'+boundary+'"',"","--"+boundary,textPart,"--"+boundary,'Content-Type: application/pdf; name="'+name+'"','Content-Disposition: attachment; filename="'+name+'"',"Content-Transfer-Encoding: base64","",b64(input.attachment.bytes),"--"+boundary+"--",""].join("\r\n")).toString("base64url");
}
export async function deliverHrMail(id:string,body:string,attachment?:Attachment){
  const {prisma}=await import("@/lib/prisma");
  const row=await prisma.hrEmailLog.findUnique({where:{id}});
  if(!row)return {status:"FAILED",message:"Email log not found."};
  const claim=await prisma.hrEmailLog.updateMany({where:{id,status:"PENDING"},data:{status:"SENDING"}});
  if(!claim.count)return {status:"UNKNOWN",message:"Email was already processed or is being sent."};
  const finish=async(status:string,message:string,providerId?:string)=>{
    await prisma.hrEmailLog.update({where:{id},data:{status,error:status==="SENT"?null:message,providerId:providerId||null}});
    return {status,message};
  };
  let submitted=false;
  try{
    const config=await getEmailConfig();
    if(!row.recipient||!validHrEmail(row.recipient))return finish("SKIPPED","Email not sent: employee email is missing or invalid.");
    if(row.eventType==="LEAVE_REVIEW"&&!config?.leaveNotifications)return finish("SKIPPED","Leave email notifications are disabled.");
    if(!config?.senderEmail||!config.refreshEncrypted)return finish("SKIPPED","Email not sent: connect Gmail in Shop Settings.");
    if(row.staffUserId){
      const staff=await prisma.staffEmploymentProfile.findUnique({where:{userId:row.staffUserId},select:{email:true}});
      if(staff?.email!==row.recipient)return finish("SKIPPED","Email not sent: employee address changed.");
    }
    const auth=await senderToken();
    const raw=mime({from:auth.email,to:row.recipient,subject:row.subject,body,attachment});
    submitted=true;
    const r=await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{method:"POST",headers:{Authorization:"Bearer "+auth.accessToken,"Content-Type":"application/json"},body:JSON.stringify({raw}),cache:"no-store",signal:AbortSignal.timeout(20000)});
    if(!r.ok)return finish(r.status>=500?"UNKNOWN":"FAILED","Gmail rejected or could not confirm the send (HTTP "+r.status+"). Check Email Activity before resending.");
    const j=await r.json();
    if(typeof j.id!=="string")return finish("UNKNOWN","Gmail response did not confirm sending. Check Gmail Sent.");
    return finish("SENT","Email sent to "+row.recipient+".",j.id);
  }catch{return finish(submitted?"UNKNOWN":"FAILED",submitted?"Gmail send outcome unknown. Check Sent before resending.":"Email could not be sent. Check Gmail connection and attachment size.");}
}
