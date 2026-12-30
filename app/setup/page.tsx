import type { Metadata } from "next";
import { Setup } from "@/components/features/setup/Setup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set up" };

/** The guided setup. The wizard itself asks the server which step it is on and who may see it. */
export default function SetupPage() {
  return <Setup />;
}
