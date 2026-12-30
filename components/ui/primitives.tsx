"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Delete, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import RubberSegment from "@/components/reactbits/RubberSegment";

/* ------------------------------------------------------------------ Button */
const buttonVariants = cva(
  "group inline-flex max-w-full select-none items-center justify-center gap-2.5 whitespace-nowrap rounded-full font-medium tracking-[-0.005em] transition-[background-color,color,border-color,opacity,transform] duration-200 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-2",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:opacity-92",
        outline: "border border-border bg-background text-foreground hover:bg-card",
        soft: "border border-border bg-background text-foreground hover:bg-card",
        // No ghost buttons: the quiet variant is a filled pale capsule, so it always reads as a button.
        ghost: "bg-secondary text-foreground hover:bg-foreground hover:text-background",
        danger: "bg-destructive text-white hover:opacity-90",
        success: "bg-success text-white hover:opacity-90",
      },
      size: {
        sm: "h-9 px-4 text-[12px]",
        md: "h-[42px] px-5 text-[13px]",
        lg: "h-[60px] px-7 text-[16px]",
        xl: "min-h-[76px] px-7 text-[16px] md:text-[18px]",
        icon: "h-11 w-11 px-0",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button({ className, variant, size, loading, children, disabled, type = "button", ...props }, ref) {
  return (
    <button ref={ref} type={type} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {rollChildren(children)}
    </button>
  );
});

/**
 * Rolling label: short plain-text labels roll up on hover with a copy rolling in below.
 * Long labels (common in Kannada and Hindi) skip the roll and may wrap, so they never
 * push a phone layout wider than the screen.
 */
function rollChildren(children: React.ReactNode): React.ReactNode {
  return React.Children.map(children, (child) =>
    typeof child === "string" && child.trim().length > 24 ? (
      <span className="min-w-0 whitespace-normal text-center leading-tight">{child}</span>
    ) : typeof child === "string" && child.trim() ? (
      <span className="capsule-roll">
        <span>{child}</span>
        <span aria-hidden="true">{child}</span>
      </span>
    ) : (
      child
    ),
  );
}

/* ------------------------------------------------------------------ Layout */
export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("hl-card", className)} {...props} />;
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; eyebrow?: React.ReactNode }) {
  return (
    <div className="hl-fade-up mb-5 flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {eyebrow ? <p className="t-label mb-3">{eyebrow}</p> : null}
        <h1 className="t-title text-foreground">{title}</h1>
        {subtitle ? <p className="mt-4 max-w-xl text-[15px] leading-[1.45] tracking-[0.013em] text-muted-foreground">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SectionTitle({ title, subtitle, action, icon }: { title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {icon ? <div className="mt-[3px] shrink-0 text-muted-foreground [&_svg]:h-4 [&_svg]:w-4">{icon}</div> : null}
        <div className="min-w-0">
          <h2 className="t-headline">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{subtitle}</p> : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Form */
function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("hl-label", className)} {...props} />;
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn("hl-input", className)} {...props} />;
});

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn("hl-input min-h-[88px] resize-y", className)} {...props} />;
});

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...props }, ref) {
  return <select ref={ref} className={cn("hl-input", className)} {...props} />;
});

export function Field({ label, hint, error, children, htmlFor }: { label: React.ReactNode; hint?: React.ReactNode; error?: React.ReactNode; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p className="mt-1.5 text-[12.5px] font-medium text-destructive" role="alert">{error}</p> : hint ? <p className="mt-1.5 text-[12.5px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Feedback */
type Tone = "neutral" | "info" | "warn" | "ok" | "danger" | "muted";
const toneClass: Record<Tone, string> = {
  neutral: "border border-current/40 text-foreground",
  info: "bg-brand-soft text-brand",
  warn: "bg-warning-soft text-warning",
  ok: "bg-success-soft text-success",
  danger: "bg-danger-soft text-destructive",
  muted: "bg-muted text-muted-foreground",
};

export function Badge({ tone = "neutral", children, className, dot }: { tone?: Tone; children: React.ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-[6.5px] px-2 py-[5px] text-[12px] font-normal uppercase leading-[1.25] tracking-[0.03em]", toneClass[tone], className)}>
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function Alert({ tone = "neutral", title, children, className, action }: { tone?: Tone; title?: React.ReactNode; children?: React.ReactNode; className?: string; action?: React.ReactNode }) {
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex items-start justify-between gap-3 rounded-[16px] px-4 py-3 text-[14px] leading-relaxed", toneClass[tone], className)}>
      <div className="min-w-0">
        {title ? <div className="font-medium">{title}</div> : null}
        {children ? <div className={cn(title && "mt-0.5", "opacity-90")}>{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon?: React.ReactNode; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[16px] border border-dashed border-border-strong px-5 py-12 text-center">
      {icon ? <div className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-card text-muted-foreground">{icon}</div> : null}
      <p className="text-[15px] font-medium">{title}</p>
      {text ? <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted-foreground">{text}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Segmented control */
/** Segmented control (React Bits RubberSegment: radiogroup, roving focus, reduced-motion aware). */
export function Segmented<T extends string>({ value, onChange, options, label, size = "md", full }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: React.ReactNode; icon?: React.ReactNode }>; label: string; size?: "md" | "lg"; /** Stretch across the row with equal options (phone app). */ full?: boolean }) {
  return (
    <RubberSegment
      aria-label={label}
      items={options.map((o) => ({ value: o.value, label: o.label, icon: o.icon }))}
      value={value}
      onChange={(v) => onChange(v as T)}
      size={size === "lg" ? "lg" : "md"}
      trackColor="var(--secondary)"
      thumbColor="var(--brand)"
      textColor="var(--muted-foreground)"
      activeTextColor="var(--brand-foreground)"
      equalSlots={full}
      className={full ? "!grid w-full" : "max-w-full"}
    />
  );
}

/* ------------------------------------------------------------------ Keypad */
/**
 * Large touch keypad for Member IDs and clothes counts. Works with a physical keyboard too
 * (the display is a real input). Keys are ≥56px for gloved or hurried taps.
 */
export function Keypad({ onKey, extraKey, disabled }: { onKey: (k: string) => void; extraKey?: { label: React.ReactNode; value: string; aria: string }; disabled?: boolean }) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const cls = "h-[62px] rounded-[16px] border border-border bg-card text-[21px] font-normal sm:text-[26px] num transition-[transform,background-color] duration-100 active:scale-[0.96] active:bg-secondary disabled:opacity-40 sm:h-[68px]";
  return (
    <div className="kp grid grid-cols-3 gap-2.5" aria-label="Number keypad">
      {keys.map((k) => (
        <button key={k} type="button" className={cls} disabled={disabled} onClick={() => onKey(k)}>
          {k}
        </button>
      ))}
      {extraKey ? (
        <button type="button" className={cn(cls, "text-[16px]")} disabled={disabled} aria-label={extraKey.aria} onClick={() => onKey(extraKey.value)}>
          {extraKey.label}
        </button>
      ) : (
        <span />
      )}
      <button type="button" className={cls} disabled={disabled} onClick={() => onKey("0")}>
        0
      </button>
      <button type="button" className={cls} disabled={disabled} aria-label="Delete last digit" onClick={() => onKey("back")}>
        <Delete className="mx-auto h-6 w-6" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Member ID keypad. IDs look like AG0137: two letters, then digits. It shows letters while the
 * ID is still in its letter part and switches itself to numbers after the second letter; the
 * "123" / "ABC" key switches by hand for unusual IDs. Works with a hardware keyboard too
 * (the display above it is a real input).
 */
export function MemberKeypad({ value, onKey, disabled }: { value: string; onKey: (k: string) => void; disabled?: boolean }) {
  const auto: "letters" | "digits" = value.length < 2 && /^[A-Z]*$/i.test(value) ? "letters" : "digits";
  const [manual, setManual] = React.useState<{ mode: "letters" | "digits"; at: string } | null>(null);
  // A manual choice holds until the value changes length past where it was made.
  const mode = manual && manual.at === value ? manual.mode : auto;
  const key = "h-[52px] rounded-[16px] border border-border bg-card text-[17px] font-normal sm:text-[19px] num transition-[transform,background-color] duration-100 active:scale-[0.95] active:bg-secondary disabled:opacity-40 sm:h-[56px]";
  const toggle = (
    <button type="button" className={cn(key, "bg-secondary text-[13px] font-medium")} disabled={disabled} onClick={() => setManual({ mode: mode === "letters" ? "digits" : "letters", at: value })} aria-label={mode === "letters" ? "Show numbers" : "Show letters"}>
      {mode === "letters" ? "123" : "ABC"}
    </button>
  );
  const back = (
    <button type="button" className={key} disabled={disabled || !value} aria-label="Delete last character" onClick={() => onKey("back")}>
      <Delete className="mx-auto h-5 w-5" aria-hidden="true" />
    </button>
  );
  return (
    <div className="kp relative" aria-label={mode === "letters" ? "Letter keypad" : "Number keypad"}>
      {mode === "letters" ? (
        <div key="letters" className="keypad-swap grid grid-cols-7 gap-1.5">
          {"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((l) => (
            <button key={l} type="button" className={key} disabled={disabled} onClick={() => onKey(l)}>
              {l}
            </button>
          ))}
          {toggle}
          {back}
        </div>
      ) : (
        <div key="digits" className="keypad-swap grid grid-cols-3 gap-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <button key={d} type="button" className={cn(key, "h-[58px] text-[20px] sm:h-[62px] sm:text-[24px]")} disabled={disabled} onClick={() => onKey(d)}>
              {d}
            </button>
          ))}
          {toggle}
          <button type="button" className={cn(key, "h-[58px] text-[20px] sm:h-[62px] sm:text-[24px]")} disabled={disabled} onClick={() => onKey("0")}>
            0
          </button>
          {back}
        </div>
      )}
    </div>
  );
}

export function KeyValue({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-[14.5px] font-medium">{children}</dd>
    </div>
  );
}

/* ------------------------------------------------------------------ 12-hour time picker */
/** Stores "HH:MM" (24h) but shows hour · minute · am/pm, as staff read times. */
export function TimeSelect({ value, onChange, id, allowEmpty, disabled }: { value: string; onChange: (v: string) => void; id?: string; allowEmpty?: boolean; disabled?: boolean }) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value || "");
  const h24 = m ? Number(m[1]) : null;
  const min = m ? m[2] : "00";
  const h12 = h24 === null ? "" : String(h24 % 12 === 0 ? 12 : h24 % 12);
  const pm = h24 !== null && h24 >= 12;
  const set = (h: string, mm: string, isPm: boolean) => {
    if (!h) return onChange("");
    let hour = Number(h) % 12;
    if (isPm) hour += 12;
    onChange(`${String(hour).padStart(2, "0")}:${mm}`);
  };
  const minutes = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));
  if (!minutes.includes(min)) minutes.push(min);
  return (
    <div className="flex gap-2">
      <select id={id} className="hl-input w-auto flex-1" value={h12} disabled={disabled} onChange={(e) => set(e.target.value, min, pm)} aria-label="Hour">
        {allowEmpty || !h12 ? <option value="">{allowEmpty ? "Not set" : "—"}</option> : null}
        {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
      <select className="hl-input w-auto flex-1" value={min} disabled={disabled || !h12} onChange={(e) => set(h12, e.target.value, pm)} aria-label="Minutes">
        {minutes.sort().map((mm) => <option key={mm} value={mm}>{mm}</option>)}
      </select>
      <select className="hl-input w-auto flex-1" value={pm ? "pm" : "am"} disabled={disabled || !h12} onChange={(e) => set(h12, min, e.target.value === "pm")} aria-label="am or pm">
        <option value="am">am</option>
        <option value="pm">pm</option>
      </select>
    </div>
  );
}
