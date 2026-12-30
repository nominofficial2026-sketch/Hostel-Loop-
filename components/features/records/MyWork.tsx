"use client";

import { ActivityList, ActivityRow } from "./Activity";
import { useSession } from "@/components/providers/SessionProvider";
import { ConfirmDialog, type Question } from "@/components/ui/ConfirmDialog";
import { Badge, Button, Card, EmptyState, PageHeader, SectionTitle } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/client/format";
import { discard, listOutbox, subscribe, syncNow, type OutboxItem } from "@/lib/client/offline";
import { useData } from "@/lib/client/useData";
import { cn } from "@/lib/utils";
import { RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { StaleBanner } from "@/components/features/common";

export function MyWork() {
  const { t, online } = useSession();
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [question, setQuestion] = useState<Question | null>(null);
  const mine = useData<ActivityRow[]>("/api/data/activity?mine=1&limit=40");
  useEffect(() => {
    const load = () => void listOutbox().then(setItems);
    load();
    return subscribe(load);
  }, []);
  return (
    <div className="hl-fade-up">
      <PageHeader title={t("nav.myWork")} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title={t("work.onDevice")} action={<Button size="sm" variant="soft" disabled={!online} onClick={() => void syncNow(true)}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> {t("sync.retry")}</Button>} />
          {items.length === 0 ? (
            <EmptyState title={t("sync.allSaved")} />
          ) : (
            <ul className="space-y-2">
              {items.slice().reverse().map((i) => (
                <li key={i.operation_id} className={cn("rounded-[16px] p-3", i.status === "failed" || i.status === "conflict" ? "bg-danger-soft" : "bg-muted")}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-medium">{i.label}</p>
                      <p className="text-[12.5px] text-muted-foreground">{formatDateTime(i.created_at)}{i.result_summary ? ` · ${i.result_summary}` : ""}</p>
                      {i.last_error && i.status !== "confirmed" ? <p className="mt-1 text-[12.5px] text-destructive">{i.last_error}</p> : null}
                    </div>
                    <Badge tone={i.status === "confirmed" ? "ok" : i.status === "failed" || i.status === "conflict" ? "danger" : "info"}>{t(`state.${i.status}`)}</Badge>
                  </div>
                  {i.status === "failed" ? (
                    <button type="button" className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-medium text-destructive" onClick={() => setQuestion({ title: t("work.removeTitle"), detail: t("work.removeDetail"), action: t("common.remove"), run: () => discard(i.operation_id) })}>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> {t("common.remove")}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <SectionTitle title={t("work.uploaded")} />
          <StaleBanner stale={mine.stale} at={mine.at} />
          <ActivityList rows={mine.data ?? []} />
        </Card>
      </div>
      <ConfirmDialog question={question} onClose={() => setQuestion(null)} />
    </div>
  );
}
