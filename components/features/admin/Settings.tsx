"use client";

import { SystemHealth } from "./SystemHealth";
import { useSession } from "@/components/providers/SessionProvider";
import HoldButton from "@/components/reactbits/HoldButton";
import SpringCheck from "@/components/reactbits/SpringCheck";
import SquishSwitch from "@/components/reactbits/SquishSwitch";
import { Loading } from "@/components/ui/Loading";
import { Alert, Badge, Button, Card, Field, Input, PageHeader, SectionTitle, Segmented, Select, TimeSelect } from "@/components/ui/primitives";
import { toastManager } from "@/components/ui/toast";
import { apiGet, apiPost, runOp } from "@/lib/client/api";
import { formatDateTime } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import { PERMISSIONS, ROLE_LABEL, ROLES } from "@/lib/shared/permissions";
import { Archive, Rocket, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { LoadError } from "@/components/features/common";

/**
 * Go live (central admin only, while still testing): every branch gets fresh, empty records, the
 * practice spreadsheet stays in Drive as "(practice)", staff added while testing are paused, and
 * setup closes for good. A press-and-hold because it can't be undone.
 */
function GoLivePanel() {
  const [mode, setMode] = useState<string | null>(null);
  const [result, setResult] = useState<{ branches: number; paused: number } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void apiGet<{ mode: string }>("/api/setup").then((s) => setMode(s.mode)).catch(() => setMode(null));
  }, []);
  if (mode !== "testing" && !result) return null;
  return (
    <div className="mb-8 overflow-hidden rounded-[18px] border border-border bg-card">
      <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="max-w-[62ch]">
          <p className="flex items-center gap-2 text-[13px] font-medium text-brand"><Rocket className="h-4 w-4" /> {result ? "Live" : "Testing"}</p>
          <h2 className="mt-2 font-display text-[21px] md:text-[30px] uppercase leading-none">{result ? "Hostel Loop is live" : "Go live"}</h2>
          <p className="mt-3 text-[14.5px] leading-[1.55] text-muted-foreground">
            {result
              ? `Fresh records are ready for ${result.branches} branch(es). ${result.paused} staff account(s) from testing were paused — switch them back on in Staff if they are real.`
              : "When testing is finished: every branch starts with fresh, empty records (the practice sheet stays in Drive), staff added while testing are paused, and setup closes for good."}
          </p>
          {error ? <p className="mt-3 text-[13.5px] text-destructive">{error}</p> : null}
        </div>
        {result ? null : (
          <HoldButton
            holdTime={1800}
            size="lg"
            radius={999}
            backgroundColor="var(--secondary)"
            fillColor="var(--brand)"
            textColor="var(--foreground)"
            fillTextColor="var(--brand-foreground)"
            doneLabel="Going live…"
            onHold={async () => {
              setError("");
              try {
                setResult(await apiPost<{ branches: number; paused: number }>("/api/setup/go-live", {}));
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Hold to go live
          </HoldButton>
        )}
      </div>
    </div>
  );
}

const ok = (title: string) => toastManager.add({ title, type: "success" });

const fail = (e: unknown) => toastManager.add({ title: (e as Error).message, type: "error" });

interface SettingsData {
  branch: Record<string, unknown>;
  values: Record<string, string>;
  definitions: Record<string, { label: string; help: string; type: string }>;
  floors: Array<{ floor_id: string; label: string; sort_order: number; status: string }>;
  branches: Array<Record<string, unknown>>;
  canEdit: boolean;
  canCentral: boolean;
  archivable: string[];
  archives: Array<Record<string, unknown>>;
  canArchive: boolean;
}

export function AdminSettings() {
  const { can } = useSession();
  const [tab, setTab] = useState<"branch" | "floors" | "central" | "archive" | "system">("branch");
  const d = useData<SettingsData>("/api/data/settings");
  const tabs = [
    { value: "branch" as const, label: "Schedules" },
    { value: "floors" as const, label: "Floors" },
    ...(can("settings.central.manage") ? [{ value: "central" as const, label: "Branches & roles" }] : []),
    ...(can("archive.run") ? [{ value: "archive" as const, label: "Archive" }] : []),
    ...(can("settings.central.manage", "audit.view") ? [{ value: "system" as const, label: "System health" }] : []),
  ];
  return (
    <div className="hl-fade-up">
      <PageHeader title="Branch Settings" subtitle="Times, places and rules for this hostel. Changes apply straight away." actions={<Segmented label="Settings section" value={tab} onChange={setTab} options={tabs} />} />
      {can("settings.central.manage") ? <GoLivePanel /> : null}
      {d.error && !d.data ? <LoadError error={d.error} onRetry={d.reload} /> : null}
      {!d.data && !d.error ? <Loading /> : null}
      {d.data ? (
        tab === "branch" ? <BranchValues d={d.data} reload={d.reload} /> : tab === "floors" ? <Floors d={d.data} reload={d.reload} /> : tab === "central" ? <Central d={d.data} reload={d.reload} /> : tab === "archive" ? <ArchivePanel d={d.data} reload={d.reload} /> : <SystemHealth />
      ) : null}
    </div>
  );
}

function BranchValues({ d, reload }: { d: SettingsData; reload: () => void }) {
  const [values, setValues] = useState(d.values);
  const [busy, setBusy] = useState(false);
  useEffect(() => setValues(d.values), [d.values]);
  const unset = !values.parcel_collection_start || !values.parcel_transfer_cutoff;
  return (
    <Card className="p-5 sm:p-6">
      {unset ? <Alert tone="warn" className="mb-4" title="Parcel schedule not configured">Until the transfer cutoff and collection window are set, accepted parcels wait for a supervisor release instead of becoming ready automatically.</Alert> : null}
      <div className="grid gap-4 md:grid-cols-2">
        {Object.entries(d.definitions).map(([key, def]) => (
          <Field key={key} label={def.label} hint={def.help} htmlFor={`set-${key}`}>
            {def.type === "clock" ? (
              <TimeSelect id={`set-${key}`} value={values[key] ?? ""} allowEmpty disabled={!d.canEdit} onChange={(v) => setValues({ ...values, [key]: v })} />
            ) : def.type === "bool" ? (
              <div className="flex h-12 items-center gap-3">
                <SquishSwitch id={`set-${key}`} checked={values[key] === "true"} disabled={!d.canEdit} onChange={(on) => setValues({ ...values, [key]: on ? "true" : "false" })} ariaLabel={def.label} trackColor="var(--secondary)" trackOnColor="var(--brand)" thumbColor="var(--card)" thumbOnColor="var(--brand-foreground)" width={52} height={30} />
                <span className="text-[14px] text-muted-foreground">{values[key] === "true" ? "Yes" : "No"}</span>
              </div>
            ) : (
              <Input id={`set-${key}`} type={def.type === "number" ? "number" : "text"} value={values[key] ?? ""} disabled={!d.canEdit} onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
            )}
          </Field>
        ))}
      </div>
      {d.canEdit ? (
        <Button className="mt-5" loading={busy} onClick={async () => {
          setBusy(true);
          const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== d.values[k]));
          try { await runOp("settings.update", { values: changed }); ok("Settings saved"); reload(); } catch (e) { fail(e); } finally { setBusy(false); }
        }}><Save className="h-4 w-4" aria-hidden="true" /> Save settings</Button>
      ) : <p className="mt-4 text-[13px] text-muted-foreground">Read-only for your role.</p>}
    </Card>
  );
}

function Floors({ d, reload }: { d: SettingsData; reload: () => void }) {
  const [label, setLabel] = useState("");
  return (
    <Card className="p-5">
      <SectionTitle title="Floors" subtitle="Workers choose a floor when they start. Use the names staff actually use; none are pre-filled." />
      <ul className="space-y-2">
        {d.floors.map((f) => (
          <li key={f.floor_id} className="flex items-center justify-between gap-2 rounded-[16px] bg-muted px-4 py-2.5">
            <span className="text-[14px] font-medium">{f.label}</span>
            <span className="flex items-center gap-2">
              <Badge tone={f.status === "active" ? "ok" : "muted"}>{f.status}</Badge>
              {d.canEdit ? <Button size="sm" variant="ghost" onClick={async () => { try { await runOp("floor.upsert", { floor_id: f.floor_id, label: f.label, sort_order: f.sort_order, status: f.status === "active" ? "inactive" : "active" }); reload(); } catch (e) { fail(e); } }}>{f.status === "active" ? "Deactivate" : "Activate"}</Button> : null}
            </span>
          </li>
        ))}
      </ul>
      {d.canEdit ? (
        <form className="mt-4 flex gap-2" onSubmit={async (e) => { e.preventDefault(); try { await runOp("floor.upsert", { label, sort_order: d.floors.length + 1, status: "active" }); setLabel(""); reload(); } catch (err) { fail(err); } }}>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Floor name" aria-label="New floor name" />
          <Button type="submit" disabled={!label.trim()}>Add floor</Button>
        </form>
      ) : null}
    </Card>
  );
}

function Central({ d, reload }: { d: SettingsData; reload: () => void }) {
  const [form, setForm] = useState({ branch_code: "", branch_name: "", city: "", timezone: "Asia/Kolkata", workbook_id: "" });
  const [role, setRole] = useState<string>("laundry_operator");
  const staff = useData<{ roles: Array<{ role: string; permissions: string[] }> }>("/api/data/staff");
  const [perms, setPerms] = useState<string[]>([]);
  useEffect(() => setPerms(staff.data?.roles.find((r) => r.role === role)?.permissions ?? []), [staff.data, role]);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="p-5">
        <SectionTitle title="Branches" subtitle="Each branch keeps its records in its own Google Sheet. The app checks the sheet and fills in its tabs." />
        <ul className="mb-4 space-y-2">
          {d.branches.map((b) => (
            <li key={String(b.branch_id)} className="rounded-[16px] bg-muted px-4 py-2.5 text-[13.5px]">
              <b>{String(b.branch_code)}</b> · {String(b.branch_name)} · {String(b.timezone)} <Badge tone={b.status === "active" ? "ok" : "muted"} className="ml-1">{String(b.status)}</Badge>
              <p className="truncate text-[12px] text-muted-foreground">Workbook {String(b.workbook_id) || "not set"}</p>
            </li>
          ))}
        </ul>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Code" htmlFor="b-c"><Input id="b-c" value={form.branch_code} onChange={(e) => setForm({ ...form, branch_code: e.target.value.toUpperCase() })} placeholder="e.g. MYS" /></Field>
          <Field label="Name" htmlFor="b-n"><Input id="b-n" value={form.branch_name} onChange={(e) => setForm({ ...form, branch_name: e.target.value })} /></Field>
          <Field label="City" htmlFor="b-ci"><Input id="b-ci" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
          <Field label="Timezone" htmlFor="b-tz"><Input id="b-tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} /></Field>
          <Field label="Branch workbook ID" hint="From the Google Sheet URL." htmlFor="b-w"><Input id="b-w" value={form.workbook_id} onChange={(e) => setForm({ ...form, workbook_id: e.target.value })} /></Field>
        </div>
        <Button className="mt-4" disabled={!form.branch_code || !form.branch_name} onClick={async () => { try { await runOp("branch.upsert", { ...form, status: "active" }); ok("Branch saved"); reload(); } catch (e) { fail(e); } }}>Add branch</Button>
      </Card>
      <Card className="p-5">
        <SectionTitle title="Role permissions" subtitle="Changes apply at once to everyone with the role. The Central Super Admin can always do everything." />
        <Select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">{ROLES.filter((r) => r !== "central_super_admin").map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select>
        <div className="mt-3 grid max-h-80 gap-1 overflow-auto">
          {Object.entries(PERMISSIONS).map(([key, label]) => (
            <div key={key} className="rounded-[6.5px] px-2 py-1.5 hover:bg-muted">
              <SpringCheck label={label} checked={perms.includes(key)} onChange={() => setPerms((p) => (p.includes(key) ? p.filter((x) => x !== key) : [...p, key]))} color="var(--foreground)" fillColor="var(--brand)" checkColor="var(--brand-foreground)" boxSize={18} boxRadius={5} fontSize={13} strike="none" />
            </div>
          ))}
        </div>
        <Button className="mt-3" onClick={async () => { try { await runOp("rolePermissions.update", { role, permissions: perms }); ok("Role updated"); staff.reload(); } catch (e) { fail(e); } }}>Save role</Button>
      </Card>
    </div>
  );
}

function ArchivePanel({ d, reload }: { d: SettingsData; reload: () => void }) {
  const [before, setBefore] = useState("");
  const [tabs, setTabs] = useState<string[]>(d.archivable);
  const [busy, setBusy] = useState(false);
  return (
    <Card className="p-5">
      <SectionTitle title="Verified archive export" subtitle="Copies eligible history to a private archive file, reads it back and verifies row count, IDs and checksum. Source rows are kept — removing them needs an approved retention policy." icon={<Archive className="h-4 w-4" />} />
      <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
        <Field label="Archive records before" htmlFor="ar-d"><Input id="ar-d" type="date" value={before} onChange={(e) => setBefore(e.target.value)} /></Field>
        <div>
          <p className="hl-label">Tabs</p>
          <div className="flex flex-wrap gap-2">
            {d.archivable.map((t) => <label key={t} className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-[12.5px]"><input type="checkbox" className="accent-[var(--foreground)]" checked={tabs.includes(t)} onChange={() => setTabs((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))} />{t}</label>)}
          </div>
        </div>
      </div>
      <Button className="mt-4" disabled={!before || !tabs.length} loading={busy} onClick={async () => {
        setBusy(true);
        try { const r = await runOp<{ archives: unknown[] }>("archive.export", { before_date: before, tabs }); ok(`${r.result.archives.length} archive file(s) verified`); reload(); } catch (e) { fail(e); } finally { setBusy(false); }
      }}>Export and verify</Button>
      {d.archives.length ? (
        <ul className="mt-5 space-y-2 text-[13px]">
          {d.archives.map((a) => <li key={String(a.archive_id)} className="rounded-[16px] bg-muted px-3 py-2">{String(a.tab)} · {String(a.row_count)} rows before {String(a.period_end)} · verified {formatDateTime(String(a.verified_at))} · <code className="text-[11px]">{String(a.checksum_sha256).slice(0, 16)}…</code></li>)}
        </ul>
      ) : null}
    </Card>
  );
}
