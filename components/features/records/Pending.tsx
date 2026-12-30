"use client";

import { Loading } from "@/components/ui/Loading";
import { useState } from "react";
import { CheckCircle2, ScanSearch, ShieldAlert } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { Alert, Badge, Button, Card, EmptyState, Field, PageHeader, SectionTitle, Textarea } from "@/components/ui/primitives";
import { toastManager } from "@/components/ui/toast";
import { runOp } from "@/lib/client/api";
import { useData } from "@/lib/client/useData";
import { formatDateTime } from "@/lib/client/format";
import { StaleBanner, TaskRow } from "@/components/features/common";

interface PendingData {
  tasks: Array<{ kind: string; title: string; detail: string; href: string; at: string; tone: "warn" | "info" | "danger" }>;
  exceptions: Array<{ id: string; kind: string; summary: string; detail: Record<string, unknown>; status: string; raised_at: string; raised_by: string; note: string }>;
  conflicts: Array<{ id: string; op_type: string; record_id: string; server: Record<string, unknown>; client: Record<string, unknown>; submitted_by: string; client_created_at: string; detected_at: string }>;
}

export function Pending() {
  const { t, can } = useSession();
  const d = useData<PendingData>("/api/data/pending", { pollMs: 30_000 });
  return (
    <div className="hl-fade-up">
      <PageHeader title={t("nav.pending")} subtitle="Everything that needs you — nothing here finishes by itself." />
      <StaleBanner stale={d.stale} at={d.at} />
      {!d.data && !d.error ? <Loading /> : null}
      {d.data ? (
        <div className="space-y-4">
          <Card className="p-5">
            <SectionTitle title={t("dash.whatToDo")} />
            {d.data.tasks.length ? <div className="-mx-2">{d.data.tasks.map((x, i) => <TaskRow key={i} {...x} />)}</div> : <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title={t("dash.nothingPending")} />}
          </Card>
          {can("conflicts.resolve") ? (
            <Card className="p-5">
              <SectionTitle title="Entries to double-check" subtitle="Two different counts were saved for the same student. Check the clothes, then pick the right one." icon={<ScanSearch className="h-4 w-4" />} />
              {d.data.conflicts.length ? <div className="space-y-3">{d.data.conflicts.map((c) => <ConflictCard key={c.id} c={c} onDone={d.reload} />)}</div> : <p className="text-[13.5px] text-muted-foreground">Nothing to double-check.</p>}
            </Card>
          ) : null}
          {can("exceptions.review") ? (
            <Card className="p-5">
              <SectionTitle title="Problems to check" subtitle="Counts that did not match. Add what you found; this never changes the counts." icon={<ShieldAlert className="h-4 w-4" />} />
              {d.data.exceptions.length ? <div className="space-y-3">{d.data.exceptions.map((e) => <ExceptionCard key={e.id} e={e} onDone={d.reload} />)}</div> : <p className="text-[13.5px] text-muted-foreground">No problems.</p>}
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ConflictCard({ c, onDone }: { c: PendingData["conflicts"][number]; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const resolve = async (resolution: "keep_server" | "apply_client") => {
    setBusy(resolution);
    setError("");
    try {
      await runOp("conflict.resolve", { conflict_id: c.id, resolution, verification_note: note });
      toastManager.add({ title: "Conflict resolved", type: "success" });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div id={`cfl-${c.id}`} className="rounded-[16px] bg-muted p-4">
      <p className="text-[14px] font-medium">Laundry intake · Member {String(c.client.member_id ?? c.server.member_id)}</p>
      <p className="text-[12.5px] text-muted-foreground">Entered offline by {c.submitted_by} at {formatDateTime(c.client_created_at)} · detected {formatDateTime(c.detected_at)}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div className="rounded-[16px] bg-card p-3 ring-1 ring-border">
          <p className="text-[12px] font-medium text-muted-foreground">On the server</p>
          <p className="hl-display text-[19px] md:text-[26px]">{String(c.server.count)}</p>
          <p className="text-[12px] text-muted-foreground">Room {String(c.server.room)} · {formatDateTime(String(c.server.recorded_at))}</p>
        </div>
        <div className="rounded-[16px] bg-card p-3 ring-1 ring-border">
          <p className="text-[12px] font-medium text-muted-foreground">Entered offline</p>
          <p className="hl-display text-[19px] md:text-[26px]">{String(c.client.count)}</p>
          <p className="text-[12px] text-muted-foreground">Room {String(c.client.room)}</p>
        </div>
      </div>
      <Field label="What did you verify physically?" htmlFor={`vn-${c.id}`}>
        <Textarea id={`vn-${c.id}`} className="mt-1 bg-card" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Recounted the bag with the student present: 7 items" />
      </Field>
      {error ? <Alert tone="danger" className="mt-2">{error}</Alert> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" disabled={note.trim().length < 5} loading={busy === "keep_server"} onClick={() => void resolve("keep_server")}>Server record is correct</Button>
        <Button disabled={note.trim().length < 5} loading={busy === "apply_client"} onClick={() => void resolve("apply_client")}>Offline entry is correct</Button>
      </div>
    </div>
  );
}

function ExceptionCard({ e, onDone }: { e: PendingData["exceptions"][number]; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div id={`exc-${e.id}`} className="rounded-[16px] bg-muted p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] font-medium">{e.summary}</p>
        <Badge tone={e.status === "acknowledged" ? "neutral" : "danger"}>{e.status}</Badge>
      </div>
      <p className="text-[12.5px] text-muted-foreground">{e.kind.replace(/_/g, " ")} · raised {formatDateTime(e.raised_at)} by {e.raised_by}</p>
      {e.note ? <pre className="mt-2 whitespace-pre-wrap rounded-[16px] bg-card p-3 font-sans text-[12.5px]">{e.note}</pre> : null}
      
      <Textarea className="mt-2 bg-card" value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Add a note" aria-label="Note" />
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="outline" disabled={note.trim().length < 3} loading={busy} onClick={async () => { setBusy(true); try { await runOp("exception.note", { exception_id: e.id, note }); setNote(""); onDone(); } finally { setBusy(false); } }}>Add note</Button>
        {e.status === "open" ? <Button size="sm" disabled={note.trim().length < 3} onClick={async () => { await runOp("exception.note", { exception_id: e.id, note, acknowledge: true }); setNote(""); onDone(); }}>Add note and acknowledge</Button> : null}
      </div>
    </div>
  );
}
