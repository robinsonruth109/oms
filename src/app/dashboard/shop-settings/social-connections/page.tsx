import { redirect } from "next/navigation";
import { inboxSession } from "@/lib/social-inbox";
import SocialSettings from "./social-settings";
export const dynamic="force-dynamic";
export default async function Page(){if(!await inboxSession(true))redirect("/dashboard");return <SocialSettings/>;}
