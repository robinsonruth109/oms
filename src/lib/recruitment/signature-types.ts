export const SIGNATURE_ROLES = ["CMO","PROPRIETOR","EMPLOYEE","WITNESS"] as const;
export type SignatureRole = typeof SIGNATURE_ROLES[number];
export type SignatureImages = Partial<Record<SignatureRole,{data:string;name:string}>>;
export const SIGNATURE_LABELS:Record<SignatureRole,string>={CMO:"CMO",PROPRIETOR:"Proprietor",EMPLOYEE:"Employee",WITNESS:"Witness"};
export type SignatureMetadata = {role:SignatureRole;signerName:string;version:string;updatedAt:string};
export function isSignatureRole(value:unknown):value is SignatureRole {
  return typeof value==="string" && (SIGNATURE_ROLES as readonly string[]).includes(value);
}
