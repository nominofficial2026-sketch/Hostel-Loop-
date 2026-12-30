"use client";

import { Badge, Button, Card, Field, Input, PageHeader, SectionTitle, Segmented } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import { ROLE_LABEL } from "@/lib/shared/permissions";
import { Printer } from "lucide-react";
import { useState } from "react";
import { LoadError } from "@/components/features/common";

interface ReportData {
  from: string;
  to: string;
  daily: Array<{ date: string; intake: number; returned: number; parcelsReceived: number; parcelsCollected: number }>;
  outstandingCycles: Array<{ cycle_id: string; label: string; students: number; intake: number; returned: number; outstandingStudents: number; expected_return_date: string }>;
  pendingParcels: Array<{ parcel_id: string; recipient_member_id: string; received_at: string; stage: string }>;
  custody: Record<string, number>;
  staffActivity: Array<{ name: string; actions: number }>;
  exceptions: Array<{ id: string; kind: string; summary: string; status: string; raised_at: string }>;
  conflicts: number;
  generatedAt: string;
  source: string;
}

export function Reports() {
  const [tab, setTab] = useState<"summary" | "staff">("summary");
  return (
    <div>
      <div className="hl-no-print mb-6">
        <Segmented label="Report" value={tab} onChange={setTab} options={[{ value: "summary", label: "Operations" }, { value: "staff", label: "Staff work" }]} />
      </div>
      {tab === "summary" ? <OperationsReport /> : <StaffWorkReport />}
    </div>
  );
}

interface StaffWorkRow { staff_id: string; name: string; role: string; intakeRooms: number; intakeClothes: number; returnRooms: number; returnClothes: number; lostReports: number; parcelsRegistered: number; batchesSent: number; batchesAccepted: number; parcelsHandedOver: number; corrections: number; signIns: number; lastActive: string }

/** Per-staff work summary (monitoring requirement): operational counts, not a ranking. */
function StaffWorkReport() {
  const [from, setFrom] = useState(() => new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const d = useData<{ rows: StaffWorkRow[] }>(`/api/data/staff-work?from=${from}&to=${to}`);
  const cols: Array<[keyof StaffWorkRow, string]> = [["intakeRooms", "Intake rooms"], ["intakeClothes", "Clothes in"], ["returnRooms", "Return rooms"], ["returnClothes", "Clothes back"], ["lostReports", "Lost reports"], ["parcelsRegistered", "Parcels registered"], ["batchesSent", "Batches sent"], ["batchesAccepted", "Batches accepted"], ["parcelsHandedOver", "Handed to students"], ["corrections", "Corrections"], ["signIns", "Sign-ins"]];
  return (
    <div className="hl-fade-up">
      <PageHeader title="Staff work" subtitle="What each person recorded in the period, from server-confirmed records. For planning and verification — not a performance ranking." />
      <div className="hl-no-print mb-4 flex flex-wrap items-end gap-3">
        <Field label="From" htmlFor="sw-f"><Input id="sw-f" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To" htmlFor="sw-t"><Input id="sw-t" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {d.error && !d.data ? <LoadError error={d.error} onRetry={d.reload} /> : null}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="hl-table">
            <thead><tr><th>Staff</th>{cols.map(([, l]) => <th key={l} className="text-right">{l}</th>)}<th>Last active</th></tr></thead>
            <tbody>
              {(d.data?.rows ?? []).map((r) => (
                <tr key={r.staff_id}>
                  <td><p className="font-medium">{r.name}</p><p className="text-[12px] text-muted-foreground">{ROLE_LABEL[r.role as keyof typeof ROLE_LABEL] ?? r.role}</p></td>
                  {cols.map(([k]) => <td key={k} className="num text-right">{(r[k] as number) || <span className="text-faint">0</span>}</td>)}
                  <td className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.lastActive)}</td>
                </tr>
              ))}
              {d.data && !d.data.rows.length ? <tr><td colSpan={cols.length + 2} className="text-muted-foreground">No activity in this period.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function OperationsReport() {
  const [from, setFrom] = useState(() => new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const d = useData<ReportData>(`/api/data/reports?from=${from}&to=${to}`);
  const r = d.data;
  return (
    <div className="hl-fade-up">
      <PageHeader title="Reports" subtitle={r?.source} actions={<Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4" aria-hidden="true" /> Print</Button>} />
      <div className="hl-no-print mb-4 flex flex-wrap items-end gap-3">
        <Field label="From" htmlFor="r-f"><Input id="r-f" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To" htmlFor="r-t"><Input id="r-t" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {d.error && !r ? <LoadError error={d.error} onRetry={d.reload} /> : null}
      {r ? (
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="p-5 pb-2"><SectionTitle title="Daily operational summary" /></div>
            <div className="overflow-x-auto"><table className="hl-table"><thead><tr><th>Date</th><th className="text-right">Clothes in</th><th className="text-right">Clothes back</th><th className="text-right">Parcels received</th><th className="text-right">Parcels collected</th></tr></thead>
              <tbody>{r.daily.length ? r.daily.map((x) => <tr key={x.date}><td>{x.date}</td><td className="text-right">{x.intake}</td><td className="text-right">{x.returned}</td><td className="text-right">{x.parcelsReceived}</td><td className="text-right">{x.parcelsCollected}</td></tr>) : <tr><td colSpan={5} className="text-muted-foreground">No records in this period.</td></tr>}</tbody>
            </table></div>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <SectionTitle title="Outstanding laundry (open cycles)" />
              {r.outstandingCycles.map((c) => <p key={c.cycle_id} className="rounded-[16px] bg-muted px-3 py-2 text-[13.5px]"><b>{c.label}</b> · {c.intake} in / {c.returned} back · {c.outstandingStudents} student(s) outstanding · expected {c.expected_return_date}</p>)}
              {!r.outstandingCycles.length ? <p className="text-[13.5px] text-muted-foreground">No open cycles.</p> : null}
            </Card>
            <Card className="p-5">
              <SectionTitle title="Custody transfers" />
              <div className="flex flex-wrap gap-2">{Object.entries(r.custody).map(([k, v]) => <Badge key={k}>{k.replace(/_/g, " ")}: {v}</Badge>)}</div>
              {!Object.keys(r.custody).length ? <p className="text-[13.5px] text-muted-foreground">None in this period.</p> : null}
            </Card>
            <Card className="p-5">
              <SectionTitle title={`Pending parcels from earlier days (${r.pendingParcels.length})`} />
              <ul className="max-h-64 space-y-1 overflow-auto text-[13px]">{r.pendingParcels.map((p) => <li key={p.parcel_id}><b>{p.parcel_id}</b> · {p.recipient_member_id} · {formatDateTime(p.received_at)} · {p.stage.replace(/_/g, " ")}</li>)}</ul>
            </Card>
            <Card className="p-5">
              <SectionTitle title="Staff activity" />
              <ul className="space-y-1 text-[13px]">{r.staffActivity.map((s) => <li key={s.name} className="flex justify-between"><span>{s.name}</span><b>{s.actions}</b></li>)}</ul>
            </Card>
          </div>
          <Card className="p-5">
            <SectionTitle title={`Exceptions and discrepancies · ${r.conflicts} open offline conflict(s)`} />
            <ul className="space-y-1 text-[13px]">{r.exceptions.map((e) => <li key={e.id}>{formatDateTime(e.raised_at)} · {e.summary} · <Badge tone={e.status === "resolved" ? "ok" : "danger"}>{e.status}</Badge></li>)}</ul>
            {!r.exceptions.length ? <p className="text-[13.5px] text-muted-foreground">None.</p> : null}
          </Card>
          <p className="text-[12px] text-muted-foreground">Generated {formatDateTime(r.generatedAt)}.</p>
        </div>
      ) : null}
    </div>
  );
}
