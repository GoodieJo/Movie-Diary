import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import DiaryCover from "@/components/auth/DiaryCover";
import { SESSION_COOKIE } from "@/lib/auth";
import { canResumeDiary } from "@/lib/cover-session";

// A fresh navigation (including PWA reopen) must check the current session;
// a cached cover or redirect must never be shared with another user.
export const dynamic = "force-dynamic";

export default async function CoverPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (await canResumeDiary(token)) redirect("/home");
  return <DiaryCover />;
}
