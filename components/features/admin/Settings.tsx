"use client";

import { SimpleSettings } from "./SimpleSettings";
import { SystemHealth } from "./SystemHealth";
import { useSession } from "@/components/providers/SessionProvider";
import HoldButton from "@/components/reactbits/HoldButton";
import SpringCheck from "@/components/reactbits/SpringCheck";
import { Loading } from "@/components/ui/Loading";
import { Badge, Button, Card, Field, Input, PageHeader, SectionTitle, Select } from "@/components/ui/primitives";
import { toastManager } from "@/components/ui/toast";
import { apiGet, apiPost, runOp } from "@/lib/client/api";
import { formatDateTime } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import { PERMISSIONS, ROLE_LABEL, ROLES } from "@/lib/shared/permissions";
import { Archive, Rocket } from "lucide-react";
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
  floors: Array<{ floor_id: string; label: string; sort_order: number; status: string }>;
  branches: Array<Record<string, unknown>>;
  canEdit: boolean;
  canCentral: boolean;
  archivable: string[];
  archives: Array<Record<string, unknown>>;
  canArchive: boolean;
}

export function AdminSettings() {
  const { can, t } = useSession();
  const d = useData<SettingsData>("/api/data/settings");
  const data = d.data;
  return (
    <div className="hl-fade-up">
      <PageHeader title={t("nav.settings")} subtitle={t("set.subtitle")} />
      {can("settings.central.manage") ? <GoLivePanel /> : null}
      {d.error && !data ? <LoadError error={d.error} onRetry={d.reload} /> : null}
      {!data && !d.error ? <Loading /> : null}
      {data ? (
        <SimpleSettings
          d={data}
          reload={d.reload}
          advanced={[
            ...(can("settings.central.manage") ? [{ key: "branches" as const, body: <Central d={data} reload={d.reload} /> }] : []),
            ...(can("archive.run") ? [{ key: "archive" as const, body: <ArchivePanel d={data} reload={d.reload} /> }] : []),
            ...(can("settings.central.manage", "audit.view") ? [{ key: "system" as const, body: <SystemHealth /> }] : []),
          ]}
        />
      ) : null}
    </div>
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
