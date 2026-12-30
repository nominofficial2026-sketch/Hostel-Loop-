"use client";

import Link from "next/link";
import { Avatar } from "@/components/brand/Avatar";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { ChevronRight, Ellipsis, LogOut, RefreshCw, Search, UserRound } from "lucide-react";
import StatusMark, { type StatusMarkStatus } from "@/components/reactbits/StatusMark";
import BellToggle from "@/components/reactbits/BellToggle";
import SwipeRow from "@/components/reactbits/SwipeRow";
import SquishSwitch from "@/components/reactbits/SquishSwitch";
import { runOp } from "@/lib/client/api";
import { useSession } from "@/components/providers/SessionProvider";
import { Sheet, SheetPopup } from "@/components/ui/sheet";
import { Logo, LogoWithName } from "@/components/brand/Logo";
import { NAV_ICONS } from "./icons";
import { LanguagePicker } from "@/components/ui/LanguagePicker";
import { cn } from "@/lib/utils";
import { listOutbox, syncNow, type OutboxItem } from "@/lib/client/offline";
import { useData } from "@/lib/client/useData";
import { formatDateTime, relative } from "@/lib/client/format";
import { FirstRunGate } from "./FirstRunGate";

const PRIORITY = ["/dashboard", "/laundry", "/parcels", "/transfers", "/pending", "/my-work", "/search", "/activity", "/admin/staff", "/admin/students", "/admin/reports", "/admin/settings", "/admin/audit"];

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

function useNav() {
  const { me, t } = useSession();
  const pathname = usePathname();
  return useMemo(() => {
    const items = me.nav.map((n) => ({ ...n, label: t(n.key), Icon: NAV_ICONS[n.icon] ?? Search }));
    const isActive = (href: string) => pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/")) || (href !== "/dashboard" && pathname === href);
    const sorted = [...items].sort((a, b) => PRIORITY.indexOf(a.href) - PRIORITY.indexOf(b.href));
    const current = items.find((n) => isActive(n.href));
    return { items, sorted, isActive, current };
  }, [me.nav, t, pathname]);
}

/* ------------------------------------------------------------------ status: sync */
function SyncStatus({ compact }: { compact?: boolean }) {
  const { online, outbox, t } = useSession();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<OutboxItem[]>([]);
  const ref = useOutside(open, () => setOpen(false));
  const waiting = outbox.saved_locally + outbox.pending + outbox.syncing;
  const attention = outbox.failed + outbox.conflict;
  useEffect(() => {
    if (open) void listOutbox().then(setItems);
  }, [open, outbox]);
  const status: StatusMarkStatus = !online ? "cancelled" : outbox.syncing ? "running" : attention ? "failed" : waiting ? "pending" : "done";
  const label = !online ? t("sync.offline") : outbox.syncing ? t("sync.syncing") : attention ? `${attention} ${t("sync.failed")}` : waiting ? `${waiting} ${t("sync.pending")}` : t("sync.allSaved");
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={label} className={cn("flex h-10 items-center gap-2 rounded-full px-2.5 text-[13px] font-medium transition-colors hover:bg-muted", !online || attention ? "text-destructive" : "text-muted-foreground")}>
        <StatusMark status={status} size={20} strokeWidth={2} color="currentColor" doneColor="var(--success)" errorColor="var(--destructive)" />
        {!compact ? <span className="hidden whitespace-nowrap xl:inline">{label}</span> : null}
      </button>
      {open ? (
        <div className="absolute right-0 top-12 z-50 w-[min(92vw,360px)] rounded-[16px] border border-border bg-popover p-4 shadow-[0_24px_48px_-24px_rgba(0,0,0,0.35)] hl-fade-up">
          <div className="mb-3 flex items-center justify-between">
            <p className="t-headline">{online ? t("sync.online") : t("sync.offline")}</p>
            <button type="button" onClick={() => void syncNow(true)} disabled={!online} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-secondary px-3 text-[13px] font-medium disabled:opacity-40">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> {t("sync.retry")}
            </button>
          </div>
          {items.length === 0 ? (
            <p className="text-[13.5px] text-muted-foreground">{t("sync.allSaved")}</p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-auto">
              {items.slice().reverse().map((i) => (
                <li key={i.operation_id} className="rounded-[16px] bg-muted px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13.5px] font-medium">{i.label}</span>
                    <span className={cn("shrink-0 text-[12px] font-medium", i.status === "confirmed" ? "text-success" : i.status === "failed" || i.status === "conflict" ? "text-destructive" : "text-muted-foreground")}>{t(`state.${i.status}`)}</span>
                  </div>
                  <p className="mt-0.5 text-[12px] text-faint">
                    {formatDateTime(i.created_at)}
                    {i.result_summary ? ` · ${i.result_summary}` : ""}
                    {i.last_error && i.status !== "confirmed" ? ` · ${i.last_error}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ alerts */
function Alerts() {
  const { t, can } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  const { data, reload } = useData<Array<{ id: string; title: string; body: string; created_at: string }>>("/api/data/notifications", { pollMs: 45_000 });
  const count = data?.length ?? 0;
  const canResolve = can("exceptions.review");
  return (
    <div className="relative" ref={ref}>
      {/* React Bits BellToggle: the bell rings when the panel opens; ink pill that inverts when pressed. */}
      <span className="hidden sm:inline-flex">
      <BellToggle
        size="sm"
        offLabel={t("header.notifications")}
        onLabel={t("common.close")}
        label={`${t("header.notifications")} (${count})`}
        pressed={open}
        onChange={setOpen}
        count={count}
        badge={count > 0}
        color="var(--foreground)"
        background="var(--background)"
        onColor="var(--brand-foreground)"
        onBackground="var(--brand)"
        badgeColor="var(--brand)"
        badgeTextColor="var(--brand-foreground)"
        radius={999}
        ringAmplitude={14}
        ringPasses={4}
      />
      </span>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`${t("header.notifications")} (${count})`} className="relative grid h-10 w-10 place-items-center rounded-full transition-colors hover:bg-muted sm:hidden">
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {count ? <span className="absolute right-1.5 top-1.5 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-foreground px-1 text-[10.5px] font-medium text-background num">{count > 9 ? "9+" : count}</span> : null}
      </button>
      {open ? (
        <div className="absolute right-0 top-12 z-50 w-[min(92vw,380px)] rounded-[16px] border border-border bg-popover p-4 shadow-[0_24px_48px_-24px_rgba(0,0,0,0.35)] hl-fade-up">
          <p className="t-headline mb-3">{t("header.notifications")}</p>
          {!count ? (
            <p className="text-[13.5px] text-muted-foreground">{t("header.noAlerts")}</p>
          ) : (
            <ul className="max-h-80 space-y-1.5 overflow-auto">
              {data!.map((n) => {
                const body = (
                  <div className="px-3 py-2.5">
                    <p className="text-[13.5px] font-medium">{n.title}</p>
                    <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{n.body}</p>
                    <p className="t-meta mt-1">{relative(n.created_at)}</p>
                  </div>
                );
                return (
                  <li key={n.id}>
                    {canResolve ? (
                      // React Bits SwipeRow: swipe left to mark the alert dealt with.
                      <SwipeRow
                        label={n.title}
                        height={84}
                        radius={9.5}
                        rowColor="var(--card)"
                        textColor="var(--foreground)"
                        drawerColor="var(--muted)"
                        actionColor="var(--foreground)"
                        actionWidth={84}
                        fullSwipe
                        actions={[{ id: "done", label: t("common.done"), color: "var(--foreground)", dismiss: true, onSelect: () => void runOp("notification.resolve", { notification_id: n.id }).then(reload).catch(() => undefined) }]}
                      >
                        {body}
                      </SwipeRow>
                    ) : (
                      <div className="rounded-[16px] bg-card">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <Link href="/pending" onClick={() => setOpen(false)} className="mt-3 flex h-10 items-center justify-center rounded-full bg-secondary text-[13.5px] font-medium">
            {t("nav.pending")}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ preferences (account menu + More sheet) */
function Preferences() {
  const { lang, setLanguage, look, setLook, t } = useSession();
  return (
    <div className="space-y-4">
      <div>
        <p className="t-label mb-2">{t("header.language")}</p>
        <LanguagePicker value={lang} onChange={(l) => void setLanguage(l)} label={t("header.language")} />
      </div>
      <div>
        <div className="flex items-center justify-between gap-4 rounded-[16px] border border-border px-3 py-2.5">
          <label htmlFor="pref-dark" className="text-[13.5px]">{t("theme.dark")}</label>
          {/* React Bits SquishSwitch: thumb stretches with speed and squashes at the end. */}
          <SquishSwitch id="pref-dark" checked={look.mode === "dark"} onChange={(on) => setLook({ mode: on ? "dark" : "light" })} ariaLabel={t("theme.dark")} trackColor="var(--secondary)" trackOnColor="var(--brand)" thumbColor="var(--card)" thumbOnColor="var(--brand-foreground)" width={46} height={26} />
        </div>
      </div>
    </div>
  );
}

function AccountMenu() {
  const { me, t, look, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={t("header.account")} className="rounded-full">
        <Avatar name={me.name} picture={look.picture} className="h-10 w-10 text-[13px]" />
      </button>
      {open ? (
        <div className="absolute right-0 top-12 z-50 w-72 rounded-[16px] border border-border bg-popover p-4 shadow-[0_24px_48px_-24px_rgba(0,0,0,0.35)] hl-fade-up">
          <p className="truncate text-[15px] font-medium">{me.name}</p>
          <p className="mb-4 truncate text-[12.5px] text-muted-foreground">
            {me.roleLabel} · {me.branch.code}
          </p>
          <Preferences />
          <div className="mt-4 grid gap-1 border-t border-border pt-3">
            <Link href="/account" onClick={() => setOpen(false)} className="flex h-10 items-center gap-2 rounded-[6.5px] px-2 text-[14px] hover:bg-muted">
              <UserRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> {t("header.account")}
            </Link>
            <button type="button" onClick={() => void signOut("manual")} className="flex h-10 items-center gap-2 rounded-[6.5px] px-2 text-left text-[14px] hover:bg-muted">
              <LogOut className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> {t("header.signOut")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ desktop sidebar + tablet rail */
function Sidebar() {
  const { me, t, look, signOut } = useSession();
  const { items, isActive } = useNav();
  const groups = ["overview", "operations", "records", "management"] as const;
  return (
    <aside className="hl-no-print sticky top-0 hidden h-dvh w-[284px] shrink-0 p-3 pr-0 xl:flex">
      <div className="flex w-full flex-col rounded-[28px] border border-border bg-card p-3">
        <Link href="/dashboard" className="mb-4 px-3 pt-3 [@media(min-height:900px)]:mb-7" aria-label="Hostel Loop home">
          <LogoWithName />
        </Link>
        <nav aria-label="Main" className="min-h-0 flex-1 space-y-2 overflow-y-auto [scrollbar-width:none] [@media(min-height:900px)]:space-y-5 [&::-webkit-scrollbar]:hidden">
          {groups.map((g) => {
            const list = items.filter((n) => n.group === g);
            if (!list.length) return null;
            return (
              <div key={g}>
                <p className="t-cap mb-1.5 hidden px-3 !text-faint [@media(min-height:900px)]:block">{t(`nav.group.${g}`)}</p>
                <ul className="space-y-0.5">
                  {list.map((n) => {
                    const active = isActive(n.href);
                    return (
                      <li key={n.href}>
                        <Link href={n.href} aria-current={active ? "page" : undefined} className={cn("relative flex h-[clamp(36px,4.3dvh,46px)] items-center gap-3 rounded-[16px] px-3 text-[14.5px] transition-colors", active ? "font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                          {active ? <motion.span layoutId="side-active" className="absolute inset-0 rounded-[16px] bg-brand-soft" transition={{ type: "spring", duration: 0.45, bounce: 0.2 }} /> : null}
                          <n.Icon className={cn("relative h-5 w-5 shrink-0", active && "text-brand")} strokeWidth={active ? 2.1 : 1.8} aria-hidden="true" />
                          <span className="relative truncate">{n.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className="mt-3 flex items-center gap-1.5 rounded-[20px] bg-background p-2">
          <Link href="/account" className="flex min-w-0 flex-1 items-center gap-3 rounded-[14px]" aria-label={`${t("header.account")}: ${me.name}`}>
            <Avatar name={me.name} picture={look.picture} />
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-medium">{me.name}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{me.roleLabel}</span>
            </span>
          </Link>
          <button type="button" onClick={() => void signOut("manual")} aria-label={t("header.signOut")} title={t("header.signOut")} className="grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-secondary">
            <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}

function Rail() {
  const { t, signOut } = useSession();
  const { sorted, isActive } = useNav();
  return (
    <aside className="hl-no-print sticky top-0 hidden h-dvh w-[92px] shrink-0 flex-col items-center border-r border-border py-4 md:flex xl:hidden">
      <Link href="/dashboard" aria-label="Hostel Loop home" className="mb-5">
        <Logo size={38} />
      </Link>
      <nav aria-label="Main" className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {sorted.map((n) => {
          const active = isActive(n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={cn("relative flex w-full flex-col items-center gap-1 rounded-[16px] py-2.5 text-center transition-colors", active ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {active ? <motion.span layoutId="rail-active" className="absolute inset-0 rounded-[16px] bg-brand-soft" transition={{ type: "spring", duration: 0.45, bounce: 0.2 }} /> : null}
              <n.Icon className={cn("relative h-[21px] w-[21px]", active && "text-brand")} strokeWidth={active ? 2.1 : 1.8} aria-hidden="true" />
              <span className="relative line-clamp-2 px-1 text-[10px] uppercase leading-tight tracking-[0.03em]">{n.label}</span>
            </Link>
          );
        })}
      </nav>
      <button type="button" onClick={() => void signOut("manual")} aria-label={t("header.signOut")} className="mt-3 grid h-11 w-11 place-items-center rounded-full bg-secondary">
        <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
    </aside>
  );
}

/* ------------------------------------------------------------------ phone tab bar */
function TabBar() {
  const { t, me, signOut } = useSession();
  const { sorted, isActive } = useNav();
  const [more, setMore] = useState(false);
  const primary = sorted.slice(0, 4);
  const rest = sorted.slice(4);
  const moreActive = rest.some((n) => isActive(n.href));
  const tab = "relative flex flex-1 flex-col items-center justify-center gap-[4px] pt-2 pb-1.5 text-[9.5px] uppercase tracking-[0.03em]";
  return (
    <>
      <nav aria-label="Main" className="hl-no-print chrome fixed inset-x-0 bottom-0 z-40 border-t border-border safe-b md:hidden">
        <div className="mx-auto flex h-[60px] max-w-lg px-2">
          {primary.map((n) => {
            const active = isActive(n.href);
            return (
              <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={cn(tab, active ? "text-foreground" : "text-faint")}>
                {active ? <motion.span layoutId="tab-active" className="absolute top-0 h-[2px] w-8 rounded-full bg-brand" transition={{ type: "spring", duration: 0.35, bounce: 0.15 }} /> : null}
                <n.Icon className="h-[23px] w-[23px]" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
                <span className="max-w-full truncate px-1">{n.label}</span>
              </Link>
            );
          })}
          <button type="button" onClick={() => setMore(true)} className={cn(tab, moreActive ? "text-foreground" : "text-faint")} aria-haspopup="dialog">
            {moreActive ? <span className="absolute top-0 h-[2px] w-8 rounded-full bg-foreground" /> : null}
            <Ellipsis className="h-[23px] w-[23px]" aria-hidden="true" />
            <span>{t("nav.more")}</span>
          </button>
        </div>
      </nav>
      <Sheet open={more} onOpenChange={setMore}>
        <SheetPopup side="bottom" className="max-h-[88dvh] rounded-t-[22px] bg-popover px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3">
          <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-border-strong" aria-hidden="true" />
          <div className="mb-4 flex items-center gap-3">
            <Logo size={36} />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-medium">{me.name}</p>
              <p className="truncate text-[12.5px] text-muted-foreground">
                {me.roleLabel} · {me.branch.name}
              </p>
            </div>
          </div>
          <div className="min-h-0 overflow-y-auto">
            {rest.length ? (
              <ul className="mb-5 divide-y divide-border overflow-hidden rounded-[16px] bg-muted">
                {rest.map((n) => (
                  <li key={n.href}>
                    <Link href={n.href} onClick={() => setMore(false)} className="flex h-[52px] items-center gap-3 px-4 text-[15px]">
                      <n.Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                      <span className="flex-1">{n.label}</span>
                      <ChevronRight className="h-4 w-4 text-faint" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
                <li>
                  <Link href="/account" onClick={() => setMore(false)} className="flex h-[52px] items-center gap-3 px-4 text-[15px]">
                    <UserRound className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                    <span className="flex-1">{t("header.account")}</span>
                    <ChevronRight className="h-4 w-4 text-faint" aria-hidden="true" />
                  </Link>
                </li>
              </ul>
            ) : null}
            <Preferences />
            <button type="button" onClick={() => void signOut("manual")} className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-[15px] font-medium text-primary-foreground">
              <LogOut className="h-4 w-4" aria-hidden="true" /> {t("header.signOut")}
            </button>
          </div>
        </SheetPopup>
      </Sheet>
    </>
  );
}

/* ------------------------------------------------------------------ shell */
export function AppShell({ children }: { children: ReactNode }) {
  const { me, t, signOut } = useSession();
  const router = useRouter();
  const { current } = useNav();
  const [q, setQ] = useState("");

  return (
    <FirstRunGate>
      <div className="flex min-h-dvh">
        <Sidebar />
        <Rail />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="hl-no-print chrome sticky top-0 z-30 border-b border-border safe-t xl:border-b-0">
            <div className="mx-auto flex h-14 w-full max-w-[1800px] items-center gap-1.5 px-4 sm:h-16 sm:gap-2 sm:px-6 xl:h-[68px] xl:px-8">
              <Link href="/dashboard" className="mr-1 md:hidden" aria-label="Hostel Loop home">
                <Logo size={30} />
              </Link>
              <h1 className="min-w-0 truncate text-[15px] uppercase tracking-[0.04em] md:hidden">{current?.label ?? "Hostel Loop"}</h1>
              <div className="hidden items-center gap-2 text-[13px] text-muted-foreground md:flex xl:ml-auto">
                <span className="outline-label text-foreground">{me.branch.code}</span>
                <span className="hidden max-w-[220px] truncate lg:inline">{me.branch.name}</span>
              </div>
              <form
                role="search"
                className="relative ml-auto hidden w-full max-w-[420px] sm:block md:ml-4 xl:order-first xl:ml-0 xl:max-w-[560px]"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
                }}
              >
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" aria-hidden="true" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("header.search")} aria-label={t("header.search")} className="h-10 w-full rounded-full border border-border bg-background pl-10 pr-4 text-[14px] xl:h-11 xl:bg-card outline-none placeholder:text-faint focus:border-foreground" />
              </form>
              <div className="ml-auto flex items-center gap-0.5 xl:ml-4">
                <Link href="/search" className="grid h-10 w-10 place-items-center rounded-full hover:bg-muted sm:hidden" aria-label={t("nav.search")}>
                  <Search className="h-[19px] w-[19px]" aria-hidden="true" />
                </Link>
                <SyncStatus />
                <Alerts />
                <div className="ml-1 hidden md:block xl:hidden">
                  <AccountMenu />
                </div>
                <button type="button" onClick={() => void signOut("manual")} className="group ml-2 hidden h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-border bg-background px-4 text-[12px] uppercase tracking-[0.04em] transition-colors hover:bg-card lg:inline-flex xl:hidden">
                  <span className="capsule-roll"><span>{t("header.signOut")}</span><span aria-hidden="true">{t("header.signOut")}</span></span>
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </header>
          <main id="main-content" className="pb-tabbar relative mx-auto w-full max-w-[1320px] px-4 pt-6 sm:px-6 sm:pt-10 lg:px-12 xl:flex xl:max-w-[1800px] xl:flex-1 xl:flex-col xl:px-8 xl:!pb-4 xl:pt-4">
            {children}
          </main>
        </div>
      </div>
      <TabBar />
    </FirstRunGate>
  );
}
