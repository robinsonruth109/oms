import { redirect } from "next/navigation";
import { inboxSession } from "@/lib/social-inbox";
import Inbox from "./inbox";
export const dynamic="force-dynamic";
export default async function Page(){const s=await inboxSession();if(!s)redirect("/dashboard");return <Inbox admin={s.user.role==="ADMIN"}/>;}
