"use client";

import { useSession } from "@/components/providers/SessionProvider";
import { Loading } from "@/components/ui/Loading";
import { Button, Card, Input, PageHeader, Segmented } from "@/components/ui/primitives";
import { actionLabel, formatDateTime } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import { useState } from "react";
import { LoadError } from "@/components/features/common";

export type ActivityRow = { id: string; at: string; actor: string; action: string; record_type: string; record_id: string; detail: string; origin: string; before?: string; after?: string };

/** Parcel and Member IDs mean something to people; internal ones like "lin_01x…" do not. */
const READABLE = /^[A-Z0-9-]+$/;

export function ActivityList({ rows, audit }: { rows: ActivityRow[]; audit?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length) return <p className="text-[13.5px] text-muted-foreground">Nothing yet.</p>;
  return (
    <ul className="divide-y divide-border/60">
      {rows.map((r) => (
        <li key={r.id} className="py-2.5">
          <button type="button" className="flex w-full items-center justify-between gap-3 text-left" onClick={() => audit && setOpen(open === r.id ? null : r.id)} aria-expanded={audit ? open === r.id : undefined}>
            <span className="min-w-0">
              <span className="block truncate text-[13.5px] font-medium">{actionLabel(r.action)}</span>
              <span className="block truncate text-[12.5px] text-muted-foreground">{[r.actor, audit || READABLE.test(r.record_id) ? r.record_id : "", r.origin === "offline" ? "saved without internet" : ""].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="shrink-0 text-[12px] text-muted-foreground">{formatDateTime(r.at)}</span>
          </button>
          {audit && open === r.id ? (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <pre className="overflow-auto rounded-[16px] bg-muted p-3 text-[11.5px]">{r.before ? JSON.stringify(JSON.parse(r.before), null, 2) : "— (new)"}</pre>
              <pre className="overflow-auto rounded-[16px] bg-muted p-3 text-[11.5px]">{r.after ? JSON.stringify(JSON.parse(r.after), null, 2) : "—"}</pre>
              {r.detail ? <p className="text-[12.5px] text-muted-foreground sm:col-span-2">{r.detail}</p> : null}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function Activity({ audit }: { audit?: boolean }) {
  const { t, can } = useSession();
  const [scope, setScope] = useState<"all" | "mine">(audit || can("reports.view", "audit.view") ? "all" : "mine");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const path = audit ? `/api/data/audit?limit=300&q=${encodeURIComponent(query)}` : `/api/data/activity?limit=100${scope === "mine" ? "&mine=1" : ""}&q=${encodeURIComponent(query)}`;
  const d = useData<ActivityRow[]>(path);
  return (
    <div className="hl-fade-up">
      <PageHeader title={audit ? t("nav.audit") : t("nav.activity")} subtitle={audit ? "Every change, who made it and when. Tap one to see before and after." : undefined} actions={!audit && can("reports.view", "audit.view") ? <Segmented label="Scope" value={scope} onChange={setScope} options={[{ value: "all", label: "Branch" }, { value: "mine", label: "Mine" }]} /> : null} />
      <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(q); }}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by action, ID or note" aria-label="Filter" />
        <Button type="submit" variant="soft">Filter</Button>
      </form>
      {!d.data && !d.error ? <Loading /> : null}
      {d.error && !d.data ? <LoadError error={d.error} onRetry={d.reload} /> : null}
      <Card className="p-5">
        <ActivityList rows={d.data ?? []} audit={audit} />
      </Card>
    </div>
  );
}
