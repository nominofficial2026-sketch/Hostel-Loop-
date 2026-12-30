import type { WorkFocus } from "@/lib/shared/work-focus";
import { cn } from "@/lib/utils";

const VIEW: Record<WorkFocus, string> = { both: "5 4 74 78", laundry: "5 4 54 48", parcel: "30 30 48 52" };

// The shirt stands behind the box, so in the full logo its lines stop where the box begins.
// Nothing is filled: the logo is only lines and works on any background.
const COLLAR = "M23 6 C24.8 11.4 28.2 13.6 32 13.6 C35.8 13.6 39.2 11.4 41 6";
const SHIRT = ["M23 6 L13.5 10.5 L7 21 L14.5 25.5 L18 21.5 L18 50 L46 50 L46 21.5 L49.5 25.5 L57 21 L50.5 10.5 L41 6"];
const SHIRT_BEHIND = ["M23 6 L13.5 10.5 L7 21 L14.5 25.5 L18 21.5 L18 50 L32 50", "M41 6 L50.5 10.5 L57 21 L49.5 25.5 L46 21.5 L46 36"];
const BOX = ["M54 32 L76 43 L76 69 L54 80 L32 69 L32 43 Z", "M32 43 L54 54 L76 43 M54 54 L54 80"];
const TAPE = "M43 37.5 L65 48.5 L65 56";

/**
 * The Hostel Loop logo: a shirt behind, a box in front, in thin lines the colour of the text
 * around it. `draw` lets it draw itself once. `size` sets a small fixed size, with thicker
 * lines and no tape so it stays clear.
 */
export function Logo({ focus = "both", draw, size, className }: { focus?: WorkFocus; draw?: boolean; size?: number; className?: string }) {
  const paths = [
    ...(focus === "parcel" ? [] : [...(focus === "both" ? SHIRT_BEHIND : SHIRT), COLLAR]),
    ...(focus === "laundry" ? [] : [...BOX, ...(size ? [] : [TAPE])]),
  ];
  return (
    <svg viewBox={VIEW[focus]} width={size} height={size} className={cn("shrink-0", !size && "h-auto", className)} fill="none" stroke="currentColor" strokeWidth={size ? 3.6 : 1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((d, i) => (
        <path key={d} d={d} pathLength={draw ? 1 : undefined} className={draw ? "logo-draw" : undefined} style={draw ? { animationDelay: `${0.1 + i * 0.11}s` } : undefined} />
      ))}
    </svg>
  );
}

export function LogoWithName({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-3", className)}>
      <Logo size={36} />
      <span className="flex flex-col">
        <span className="text-[17px] font-medium leading-none tracking-[-0.03em]">Hostel Loop</span>
        <span className="mt-1.5 whitespace-nowrap text-[9.5px] font-medium uppercase leading-none tracking-[0.08em] text-faint">Shree Swaminarayan Gurukul</span>
      </span>
    </span>
  );
}
