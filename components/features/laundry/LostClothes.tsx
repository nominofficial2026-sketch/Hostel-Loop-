"use client";

import { Loading } from "@/components/ui/Loading";
import { useState } from "react";
import { Check, Search } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { Alert, Badge, Button, EmptyState, Input, PageHeader, Segmented } from "@/components/ui/primitives";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import { runOp } from "@/lib/client/api";
import { useData } from "@/lib/client/useData";
import { formatDate, formatDateTime } from "@/lib/client/format";
import { LoadError, StaleBanner } from "@/components/features/common";
import FuseButton from "@/components/reactbits/FuseButton";
import { cn } from "@/lib/utils";

interface Report {
  report_id: string;
  member_id: string;
  room: string;
  intake_count: number;
  returned_count: number;
  difference: number;
  kind: "missing" | "extra";
  status: "open" | "found" | "expired";
  reported_at: string;
  reported_by: string;
  resolved_at: string;
  resolved_by: string;
  resolution_note: string;
  expires_at: string;
  cycle: string;
}

/**
 * Lost-and-found desk (confirmed procedure). Every report is proof that a student's clothes went
 * missing (or extra items appeared). When the student finds them in the lost room, whoever is on
 * the desk marks it found. Unresolved reports expire after 30 days.
 */
export function LostClothes() {
  const { t } = useSession();
  const [status, setStatus] = useState<"open" | "found" | "expired">("open");
  const [q, setQ] = useState("");
  const d = useData<Report[]>(`/api/data/lost-clothes?status=${status}`, { pollMs: 60_000 });
  const [resolving, setResolving] = useState<Report | null>(null);
  const rows = (d.data ?? []).filter((r) => !q || r.member_id.includes(q.toUpperCase()) || r.room.includes(q.toUpperCase()));
  const missingTotal = rows.filter((r) => r.kind === "missing").reduce((s, r) => s + -r.difference, 0);

  return (
    <div className="hl-fade-up">
      <PageHeader
        eyebrow={t("nav.laundry")}
        title={t("lost.title")}
        subtitle="Counts that still did not match after counting again. Kept for 30 days. Mark one as found when the student gets the clothes back."
        actions={<Segmented label="Status" value={status} onChange={setStatus} options={[{ value: "open", label: "Open" }, { value: "found", label: "Found" }, { value: "expired", label: "Expired" }]} />}
      />
      <StaleBanner stale={d.stale} at={d.at} />
      {!d.data && !d.error ? <Loading /> : null}
      {d.error && !d.data ? <LoadError error={d.error} onRetry={d.reload} /> : null}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Member ID or room" className="!pl-10" aria-label="Filter reports" />
        </div>
        {status === "open" && rows.length ? (
          <p className="text-[14px] text-muted-foreground">
            <span className="num text-[17px] md:text-[20px] font-medium text-foreground">{missingTotal}</span> clothes missing, <span className="num font-medium text-foreground">{rows.length}</span> {rows.length === 1 ? "student" : "students"}
          </p>
        ) : null}
      </div>
      {d.data && rows.length === 0 ? <EmptyState title={status === "open" ? "No open lost-clothes reports." : "Nothing here."} /> : null}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => (
          <li key={r.report_id} className="surface flex flex-col p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="mono text-[17px] md:text-[20px] font-medium">{r.member_id}</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  {t("common.room")} {r.room} · {r.cycle}
                </p>
              </div>
              <div className={cn("text-right", r.kind === "missing" ? "text-destructive" : "text-warning")}>
                <p className="num text-[32px] font-medium leading-none">{Math.abs(r.difference)}</p>
                <p className="mt-1 text-[12px] font-medium">{r.kind === "missing" ? t("lost.missing") : t("lost.extra")}</p>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-y-1 text-[13px]">
              <dt className="text-muted-foreground">Received / returned</dt>
              <dd className="num text-right font-medium">
                {r.intake_count} / {r.returned_count}
              </dd>
              <dt className="text-muted-foreground">Reported</dt>
              <dd className="text-right">{formatDateTime(r.reported_at)}</dd>
              <dt className="text-muted-foreground">By</dt>
              <dd className="truncate text-right">{r.reported_by}</dd>
              {r.status === "open" ? (
                <>
                  <dt className="text-muted-foreground">Expires</dt>
                  <dd className="text-right">{formatDate(r.expires_at)}</dd>
                </>
              ) : null}
            </dl>
            {r.status === "found" ? (
              <p className="mt-4 rounded-[16px] bg-success-soft px-3 py-2 text-[13px] text-success">
                Found {formatDateTime(r.resolved_at)} · {r.resolved_by}
                {r.resolution_note ? ` · ${r.resolution_note}` : ""}
              </p>
            ) : r.status === "expired" ? (
              <Badge tone="muted" className="mt-4 self-start">
                Expired after 30 days
              </Badge>
            ) : (
              <Button variant="outline" className="mt-5" onClick={() => setResolving(r)}>
                <Check className="h-4 w-4" aria-hidden="true" /> {t("lost.found")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {resolving ? <ResolveDialog report={resolving} onClose={() => setResolving(null)} onDone={d.reload} /> : null}
    </div>
  );
}

function ResolveDialog({ report, onClose, onDone }: { report: Report; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("Collected from the lost room");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Mark found · {report.member_id}</DialogTitle>
          <DialogDescription>The report closes and stays in the student&apos;s history.</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Input value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
          {error ? <Alert tone="danger" className="mt-3">{error}</Alert> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {/* React Bits FuseButton: "Mark found" saves only when the fuse burns out, so a wrong tap can be undone. */}
          <FuseButton
            label="Mark found"
            undoLabel="Undo"
            doneLabel="Marked found"
            commitOn="fuseEnd"
            undoWindow={4000}
            disabled={busy || note.trim().length < 2}
            size="md"
            radius={999}
            color="var(--primary-foreground)"
            background="var(--primary)"
            fuseColor="var(--warning)"
            onCommit={async () => {
              setBusy(true);
              try {
                await runOp("laundry.lost.resolve", { report_id: report.report_id, note });
                toastManager.add({ title: "Marked found", type: "success" });
                onDone();
                onClose();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
