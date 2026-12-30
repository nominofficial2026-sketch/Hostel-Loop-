"use client";

import { useSession } from "@/components/providers/SessionProvider";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Loading } from "@/components/ui/Loading";
import { Alert, Badge, Button, Card, Field, Input, PageHeader, SectionTitle, Select } from "@/components/ui/primitives";
import { toastManager } from "@/components/ui/toast";
import { apiPost, runOp } from "@/lib/client/api";
import { formatDateTime } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import { Download, Plus, Upload } from "lucide-react";
import { useState } from "react";
import { LoadError } from "@/components/features/common";

/** Minimal RFC-4180 CSV parser (quoted fields, escaped quotes, CRLF). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const TEMPLATE = "member_id,display_name,room,floor,status\r\n";

interface StudentsData {
  total: number;
  students: Array<{ student_id: string; member_id: string; display_name: string; room: string; floor_id: string; floor: string; status: string; version: number; updated_at: string }>;
  floors: Array<{ floor_id: string; label: string }>;
  imports: Array<{ import_id: string; file_name: string; created_at: string; total: number; created: number; updated: number; rejected: number }>;
}

interface Plan {
  items: Array<{ line: number; action: string; member_id: string; reason?: string; before?: Record<string, unknown> | null; after?: Record<string, unknown> }>;
  hash: string;
  summary: Record<string, number>;
}

export function AdminStudents() {
  const { can } = useSession();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const d = useData<StudentsData>(`/api/data/students?q=${encodeURIComponent(query)}`);
  const [editing, setEditing] = useState<StudentsData["students"][number] | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  return (
    <div className="hl-fade-up">
      <PageHeader
        title="Students"
        subtitle="The branch student directory used to validate Member IDs. The authoritative source and import format still need approval (decision register)."
        actions={
          <>
            {can("students.import") ? <Button variant="outline" onClick={() => setImporting(true)}><Upload className="h-4 w-4" aria-hidden="true" /> Import CSV</Button> : null}
            {can("students.edit") ? <Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" aria-hidden="true" /> Add student</Button> : null}
          </>
        }
      />
      <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(q); }}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Member ID, name or room" aria-label="Search students" />
        <Button type="submit" variant="soft">Search</Button>
      </form>
      {d.error && !d.data ? <LoadError error={d.error} onRetry={d.reload} /> : null}
      {!d.data && !d.error ? <Loading /> : null}
      {d.data ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="hl-table">
              <thead><tr><th>Member ID</th><th>Name</th><th>Room</th><th>Floor</th><th>Status</th><th>Updated</th><th /></tr></thead>
              <tbody>
                {d.data.students.map((s) => (
                  <tr key={s.student_id}>
                    <td className="font-medium">{s.member_id}</td>
                    <td>{s.display_name}</td>
                    <td>{s.room || "—"}</td>
                    <td>{s.floor || "—"}</td>
                    <td><Badge tone={s.status === "active" ? "ok" : "muted"}>{s.status}</Badge></td>
                    <td className="whitespace-nowrap text-muted-foreground">{formatDateTime(s.updated_at)}</td>
                    <td>{can("students.edit") ? <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>Edit</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-[12.5px] text-muted-foreground">Showing {d.data.students.length} of {d.data.total}.</p>
        </Card>
      ) : null}
      {d.data?.imports.length ? (
        <Card className="mt-4 p-5">
          <SectionTitle title="Import history" />
          <ul className="divide-y divide-border/60 text-[13.5px]">
            {d.data.imports.map((i) => <li key={i.import_id} className="py-2">{i.file_name} · {formatDateTime(i.created_at)} · {i.created} new, {i.updated} updated, {i.rejected} rejected of {i.total}</li>)}
          </ul>
        </Card>
      ) : null}
      {editing && d.data ? <StudentDialog student={editing === "new" ? null : editing} floors={d.data.floors} onClose={() => setEditing(null)} onSaved={d.reload} /> : null}
      {importing ? <ImportDialog onClose={() => setImporting(false)} onDone={d.reload} /> : null}
    </div>
  );
}

function StudentDialog({ student, floors, onClose, onSaved }: { student: StudentsData["students"][number] | null; floors: StudentsData["floors"]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ member_id: student?.member_id ?? "", display_name: student?.display_name ?? "", room: student?.room ?? "", floor_id: student?.floor_id ?? "", status: student?.status ?? "active" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogPopup>
        <DialogHeader><DialogTitle>{student ? "Edit student" : "Add student"}</DialogTitle><DialogDescription>Changes are audited with the original values.</DialogDescription></DialogHeader>
        <DialogPanel className="space-y-3">
          <Field label="Member ID" htmlFor="s-m"><Input id="s-m" value={form.member_id} onChange={(e) => setForm((f) => ({ ...f, member_id: e.target.value.toUpperCase() }))} /></Field>
          <Field label="Name" htmlFor="s-n"><Input id="s-n" value={form.display_name} onChange={set("display_name")} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Room (optional)" htmlFor="s-r"><Input id="s-r" value={form.room} onChange={(e) => setForm((f) => ({ ...f, room: e.target.value.toUpperCase() }))} /></Field>
            <Field label="Floor (optional)" htmlFor="s-f"><Select id="s-f" value={form.floor_id} onChange={set("floor_id")}><option value="">—</option>{floors.map((f) => <option key={f.floor_id} value={f.floor_id}>{f.label}</option>)}</Select></Field>
          </div>
          <Field label="Status" htmlFor="s-s"><Select id="s-s" value={form.status} onChange={set("status")}><option value="active">active</option><option value="inactive">inactive</option></Select></Field>
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={async () => {
            setBusy(true); setError("");
            try { await runOp("student.upsert", { ...form, ...(student ? { student_id: student.student_id, expected_version: student.version } : {}) }); onSaved(); onClose(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
          }}>Save</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(""); setPlan(null); setFileName(file.name);
    const grid = parseCsv(await file.text());
    const header = (grid[0] ?? []).map((h) => h.trim().toLowerCase());
    if (!header.includes("member_id") || !header.includes("display_name")) return setError("The first row must contain the columns member_id and display_name. Download the template.");
    const parsed = grid.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
    setRows(parsed);
    setBusy(true);
    try { setPlan(await apiPost<Plan>("/api/students/preview", { rows: parsed.map((r) => ({ member_id: r.member_id, display_name: r.display_name, room: r.room, floor: r.floor, status: r.status })) })); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogPopup className="sm:max-w-3xl">
        <DialogHeader><DialogTitle>Import students</DialogTitle><DialogDescription>Step 1: preview. Nothing is changed until you confirm. Existing records keep their original values in the audit log.</DialogDescription></DialogHeader>
        <DialogPanel className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground"><Upload className="h-4 w-4" aria-hidden="true" /> Choose CSV file<input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} /></label>
            <a className="inline-flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-medium ring-1 ring-border" href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} download="hostel-loop-students-template.csv"><Download className="h-4 w-4" aria-hidden="true" /> Template</a>
          </div>
          {fileName ? <p className="text-[13px] text-muted-foreground">{fileName} · {rows.length} rows</p> : null}
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {plan ? (
            <>
              <div className="flex flex-wrap gap-2">
                <Badge tone="ok">{plan.summary.create} new</Badge><Badge tone="info">{plan.summary.update} updated</Badge><Badge tone="muted">{plan.summary.unchanged} unchanged</Badge><Badge tone="danger">{plan.summary.reject} rejected</Badge>
              </div>
              <div className="max-h-80 overflow-auto rounded-[16px] ring-1 ring-border">
                <table className="hl-table">
                  <thead><tr><th>Line</th><th>Member ID</th><th>Action</th><th>Details</th></tr></thead>
                  <tbody>
                    {plan.items.filter((i) => i.action !== "unchanged").slice(0, 400).map((i) => (
                      <tr key={i.line}>
                        <td>{i.line}</td><td className="font-medium">{i.member_id}</td>
                        <td><Badge tone={i.action === "create" ? "ok" : i.action === "update" ? "info" : "danger"}>{i.action}</Badge></td>
                        <td className="text-[12.5px]">{i.action === "reject" ? i.reason : i.action === "update" ? Object.keys(i.after ?? {}).filter((k) => String(i.before?.[k] ?? "") !== String(i.after?.[k] ?? "")).map((k) => `${k}: ${String(i.before?.[k] ?? "") || "—"} → ${String(i.after?.[k] ?? "") || "—"}`).join("; ") : String(i.after?.display_name ?? "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {plan.summary.reject ? <Alert tone="warn">Rejected rows are not imported. Fix them in the file and import again.</Alert> : null}
            </>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!plan || plan.summary.create + plan.summary.update === 0} loading={busy} onClick={async () => {
            setBusy(true); setError("");
            try {
              const r = await runOp<{ summary: Record<string, number> }>("student.import.commit", { file_name: fileName, preview_hash: plan!.hash, rows: rows.map((x) => ({ member_id: x.member_id, display_name: x.display_name, room: x.room, floor: x.floor, status: x.status })) });
              toastManager.add({ title: `Imported: ${r.result.summary.create} new, ${r.result.summary.update} updated`, type: "success" });
              onDone(); onClose();
            } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
          }}>Confirm import</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
