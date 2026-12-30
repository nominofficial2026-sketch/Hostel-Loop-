import { Logo } from "@/components/brand/Logo";
import { cn } from "@/lib/utils";

/**
 * The one loading screen: the logo draws itself once and stays. CSS only, so it moves before any
 * script has run, and it waits a moment before showing so quick loads do not flash.
 */
export function Loading({ className }: { className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cn("loading-in grid min-h-[56dvh] place-items-center", className)}>
      <Logo draw className="w-[68px]" />
    </div>
  );
}
