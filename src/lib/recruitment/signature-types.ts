// CMO is the legacy stored key for Abdullah Al Sabbir’s company signature.
// Keep the key stable to preserve existing uploads; the current designation is CTO.
export const SIGNATURE_ROLES = ["CMO","PROPRIETOR","EMPLOYEE","WITNESS"] as const;
export type SignatureRole = typeof SIGNATURE_ROLES[number];
export type SignatureImages = Partial<Record<SignatureRole,{data:string;name:string;signatureDate:string}>>;
export const SIGNATURE_LABELS:Record<SignatureRole,string>={CMO:"CTO",PROPRIETOR:"Proprietor",EMPLOYEE:"Employee",WITNESS:"Witness"};
export type SignatureMetadata = {role:SignatureRole;signerName:string;version:string;updatedAt:string};
export function isSignatureRole(value:unknown):value is SignatureRole {
  return typeof value==="string" && (SIGNATURE_ROLES as readonly string[]).includes(value);
}

// A signature date is a calendar date supplied by the signer/admin, not an issuance timestamp.
export function validSignatureDate(value:unknown):value is string {
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith("0000"))return false;
  const date=new Date(value+"T00:00:00.000Z");
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
