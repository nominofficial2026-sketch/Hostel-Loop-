"use client";

import { Alert, Badge, Card, SectionTitle } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";

export function SystemHealth() {
  const d = useData<{ storage: string; lease: { leader: boolean; heldBy: string; lastRenewAt: number; lastError: string | null }; sheets: Record<string, unknown> & { p50: number; p95: number; p99: number; budget: { read: number; write: number }; circuit: { open: boolean } }; writers: Array<Record<string, unknown>>; photos: { ok: boolean; detail: string }; startedAt: string; cellLimitNote: string }>("/api/data/system", { pollMs: 15_000 });
  if (!d.data) return null;
  const s = d.data.sheets;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="p-5">
        <SectionTitle title="Write coordination" />
        <p className="text-[14px]">Writer lease: <Badge tone={d.data.lease.leader ? "ok" : "danger"}>{d.data.lease.leader ? "held by this server" : `held by ${d.data.lease.heldBy || "nobody"}`}</Badge></p>
        {d.data.lease.lastError ? <Alert tone="danger" className="mt-2">{d.data.lease.lastError}</Alert> : null}
        <p className="mt-2 text-[13px] text-muted-foreground">Storage: {d.data.storage === "google" ? "Google Sheets" : "Local development fake (not Google)"} · started {formatDateTime(d.data.startedAt)}</p>
        <p className="mt-1 text-[13px] text-muted-foreground">Photos: {d.data.photos.detail}</p>
      </Card>
      <Card className="p-5">
        <SectionTitle title="Google Sheets API" />
        <dl className="grid grid-cols-3 gap-2 text-[13px]">
          {[["Reads", s.reads], ["Writes", s.writes], ["429s", s.quota429], ["Uncertain", s.uncertainWrites], ["p50 ms", s.p50], ["p95 ms", s.p95], ["p99 ms", s.p99], ["Read budget", s.budget.read], ["Write budget", s.budget.write]].map(([k, v]) => (
            <div key={String(k)} className="rounded-[16px] bg-muted px-3 py-2"><dt className="text-muted-foreground">{String(k)}</dt><dd className="font-display text-[16px] md:text-[19px] uppercase leading-tight">{String(v)}</dd></div>
          ))}
        </dl>
        {s.circuit.open ? <Alert tone="danger" className="mt-2">Circuit open: requests paused after repeated failures.</Alert> : null}
      </Card>
      <Card className="p-5 lg:col-span-2">
        <SectionTitle title="Writers and queues" subtitle={d.data.cellLimitNote} />
        <div className="overflow-x-auto">
          <table className="hl-table">
            <thead><tr><th>Workbook</th><th>Commits</th><th>Jobs</th><th>Rejected</th><th>Max batch</th><th>Queue</th><th>Max queue</th><th>Wait p95 ms</th><th>Cells</th></tr></thead>
            <tbody>{d.data.writers.map((w) => <tr key={String(w.name)}><td>{String(w.name)}</td><td>{String(w.commits)}</td><td>{String(w.jobsCommitted)}</td><td>{String(w.jobsRejected)}</td><td>{String(w.maxBatch)}</td><td>{String(w.queueDepth)}</td><td>{String(w.maxQueueDepth)}</td><td>{String(w.waitP95)}</td><td>{String(w.cells ?? "—")}</td></tr>)}</tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
