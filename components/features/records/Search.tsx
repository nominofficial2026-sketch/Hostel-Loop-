"use client";

import { useSession } from "@/components/providers/SessionProvider";
import { Badge, Button, EmptyState, Input, PageHeader } from "@/components/ui/primitives";
import { useData } from "@/lib/client/useData";
import { Box, DoorOpen, Search as SearchIcon, User, UserCog } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { StaleBanner } from "@/components/features/common";

type Result = { type: string; id: string; title: string; subtitle: string; href: string };

const ICON: Record<string, typeof User> = { student: User, parcel: Box, room: DoorOpen, staff: UserCog };

const LABEL: Record<string, string> = { student: "common.student", room: "common.room", parcel: "nav.parcels", staff: "nav.staff" };

export function Search() {
  const { t } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") ?? "";
  const [value, setValue] = useState(q);
  const d = useData<Result[]>(q.length >= 2 ? `/api/data/search?q=${encodeURIComponent(q)}` : null);
  return (
    <div className="hl-fade-up">
      <PageHeader title={t("nav.search")} />
      <form className="mb-5 flex gap-2" onSubmit={(e) => { e.preventDefault(); router.replace(`/search?q=${encodeURIComponent(value.trim())}`); }}>
        <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={t("header.search")} aria-label={t("nav.search")} className="h-14 text-[17px]" autoFocus />
        <Button type="submit" size="lg"><SearchIcon className="h-4 w-4" aria-hidden="true" /> {t("nav.search")}</Button>
      </form>
      <StaleBanner stale={d.stale} at={d.at} />
      {q.length < 2 ? <EmptyState title={t("search.start")} /> : d.data && d.data.length === 0 ? <EmptyState title={t("common.notFound")} /> : null}
      <div className="grid gap-2">
        {(d.data ?? []).map((r) => {
          const Icon = ICON[r.type] ?? SearchIcon;
          return (
            <Link key={`${r.type}-${r.id}`} href={r.href} className="hl-card flex items-center gap-3 p-4 transition-shadow hover:bg-muted">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-muted"><Icon className="h-4 w-4" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium">{r.title}</span>
                <span className="block truncate text-[13px] text-muted-foreground">{r.subtitle}</span>
              </span>
              <Badge>{LABEL[r.type] ? t(LABEL[r.type]) : r.type}</Badge>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
