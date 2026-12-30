import type { ReactNode } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  children: ReactNode;
  /** Shown in a circle before the label (for example the Google mark). */
  leading?: ReactNode;
  /** Replaces the arrow. */
  icon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
} & ({ href: string; type?: never; onClick?: never } | { href?: undefined; type?: "submit" | "button"; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void });

/** The one main action of a screen: solid ink, 92px tall on every device (72px on short screens), the arrow circle inset by the same 8px all round, label rolls on hover. */
export function ContinueButton({ children, leading, icon, loading, disabled, className, href, type = "submit", onClick }: Props) {
  const cls = cn(
    "group relative flex h-[92px] w-full items-center justify-between gap-3 overflow-hidden rounded-full bg-primary pr-2 text-[18px] font-medium sm:text-[23px] text-primary-foreground shadow-[0_18px_36px_-18px_rgba(29,29,29,0.55)] transition-[transform,box-shadow,opacity] duration-200 hover:shadow-[0_22px_44px_-18px_rgba(29,29,29,0.6)] active:scale-[0.985] disabled:opacity-40 [@media(max-height:720px)]:!h-[72px]",
    leading ? "pl-2" : "pl-8",
    className,
  );
  const circle = "relative grid aspect-square h-[calc(100%-16px)] shrink-0 place-items-center rounded-full bg-primary-foreground text-primary";
  const inside = (
    <>
      <span className="pointer-events-none absolute inset-0 -translate-x-full bg-[linear-gradient(100deg,transparent_20%,rgba(255,255,255,0.14)_50%,transparent_80%)] transition-transform duration-700 group-hover:translate-x-full" aria-hidden="true" />
      {leading ? <span className={circle}>{leading}</span> : null}
      <span className="relative min-w-0 text-left leading-[1.2]">{children}</span>
      <span className={circle} aria-hidden="true">
        {loading ? <Loader2 className="h-6 w-6 animate-spin" /> : icon ?? <ArrowRight className="h-6 w-6 transition-transform duration-500 group-hover:translate-x-[3px]" />}
      </span>
    </>
  );
  if (href !== undefined) return <a href={href} className={cls}>{inside}</a>;
  return <button type={type} onClick={onClick} disabled={disabled || loading} className={cls}>{inside}</button>;
}
