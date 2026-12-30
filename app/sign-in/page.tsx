import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/server/auth/actor";
import { getRuntime } from "@/lib/server/runtime";
import { SignIn } from "@/components/features/sign-in/SignIn";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const actor = await getActor().catch(() => null);
  if (actor) redirect("/dashboard");
  const runtime = await getRuntime();
  if (runtime.central.count("Staff") === 0) redirect("/setup");
  const { reason } = await searchParams;
  return <SignIn reason={reason === "idle" || reason === "expired" ? reason : undefined} />;
}
