"use client";

import { useSession } from "@/components/providers/SessionProvider";
import KeyReveal from "@/components/reactbits/KeyReveal";
import SpringCheck from "@/components/reactbits/SpringCheck";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog, type Question } from "@/components/ui/ConfirmDialog";
import { Loading } from "@/components/ui/Loading";
import { Alert, Badge, Button, Card, Field, Input, PageHeader, SectionTitle, Select } from "@/components/ui/primitives";
import { toastManager } from "@/components/ui/toast";
import { runOp } from "@/lib/client/api";
import { formatDateTime } from "@/lib/client/format";
import { useData } from "@/lib/client/useData";
import { KeyRound, UserPlus } from "lucide-react";
import { useState } from "react";
import { LoadError } from "@/components/features/common";

interface StaffData {
  staff: Array<{ staff_id: string; login_id: string; display_name: string; email: string; branch_id: string; role: string; role_label: string; status: string; extra_permissions: string; revoked_permissions: string; last_login_at: string; locked: boolean; must_change_password: boolean }>;
  roles: Array<{ role: string; label: string; permissions: string[] }>;
  branches: Array<{ branch_id: string; name: string; code: string }>;
  permissions: Array<{ key: string; label: string }>;
  canManage: boolean;
  central: boolean;
}

export function AdminStaff() {
  const d = useData<StaffData>("/api/data/staff");
  const [editing, setEditing] = useState<StaffData["staff"][number] | "new" | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [secret, setSecret] = useState<{ name: string; pin: string } | null>(null);
  return (
    <div className="hl-fade-up">
      <PageHeader title="Staff" subtitle="One account for each person, never shared." actions={d.data?.canManage ? <Button onClick={() => setEditing("new")}><UserPlus className="h-4 w-4" aria-hidden="true" /> Add staff</Button> : null} />
      {d.error && !d.data ? <LoadError error={d.error} onRetry={d.reload} /> : null}
      {secret ? (
        <div className="mb-5 flex flex-col gap-4 rounded-[16px] bg-feature p-5 text-feature-foreground sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[13px] opacity-70">Temporary PIN for {secret.name} · shown once</p>
            {/* React Bits KeyReveal: PIN stays masked until the admin taps to reveal it; copy is one tap. */}
            <div className="mt-2">
              <KeyReveal value={secret.pin} label="Temporary PIN" mode="toggle" hideAfter={20000} prefix={0} suffix={0} copyable showIcon width={300} radius={9.5} background="color-mix(in srgb, var(--feature-foreground) 10%, transparent)" color="var(--feature-foreground)" accent="var(--feature-foreground)" />
            </div>
            <p className="mt-1 text-[12.5px] opacity-70">Give it in person. They must create their own PIN at the next sign-in.</p>
          </div>
          <Button variant="outline" className="border-current text-current" onClick={() => setSecret(null)}>Done</Button>
        </div>
      ) : null}
      {!d.data && !d.error ? <Loading /> : null}
      {d.data ? (
        <>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="hl-table">
                <thead><tr><th>Name</th><th>Sign-in ID</th><th>Role</th>{d.data.central ? <th>Branch</th> : null}<th>Status</th><th>Last sign-in</th><th /></tr></thead>
                <tbody>
                  {d.data.staff.map((s) => (
                    <tr key={s.staff_id}>
                      <td className="font-medium">{s.display_name}</td>
                      <td>{s.login_id}</td>
                      <td>{s.role_label}{s.extra_permissions || s.revoked_permissions ? <span className="ml-1 text-muted-foreground">*</span> : null}</td>
                      {d.data!.central ? <td>{d.data!.branches.find((b) => b.branch_id === s.branch_id)?.code ?? s.branch_id}</td> : null}
                      <td><Badge tone={s.status === "active" ? (s.locked ? "danger" : "ok") : "muted"}>{s.locked ? "locked" : s.must_change_password ? "temporary PIN" : s.status}</Badge></td>
                      <td className="whitespace-nowrap text-muted-foreground">{formatDateTime(s.last_login_at)}</td>
                      <td className="whitespace-nowrap">
                        {d.data!.canManage ? (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>Edit</Button>
                            {s.locked ? (
                              <Button size="sm" variant="soft" onClick={() => setQuestion({
                                title: `Unlock ${s.display_name}?`,
                                detail: "First ask them if the wrong PINs were theirs.",
                                action: "Unlock",
                                run: async () => { await runOp("staff.unlock", { staff_id: s.staff_id }); toastManager.add({ title: "Account unlocked", type: "success" }); d.reload(); },
                              })}>Unlock</Button>
                            ) : null}
                            <Button size="sm" variant="ghost" onClick={() => setQuestion({
                              title: `New PIN for ${s.display_name}?`,
                              detail: "They will be signed out everywhere, including trusted devices.",
                              action: "Make a new PIN",
                              run: async () => { const r = await runOp<{ secret?: { temporary_pin: string } }>("staff.resetPin", { staff_id: s.staff_id }); if (r.result.secret) setSecret({ name: s.display_name, pin: r.result.secret.temporary_pin }); d.reload(); },
                            })}><KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> Reset PIN</Button>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card className="mt-4 p-5">
            <SectionTitle title="What each role can do" subtitle="Central admins can change these in Branch Settings, under Roles." />
            <div className="grid gap-3 md:grid-cols-2">
              {d.data.roles.map((r) => (
                <div key={r.role} className="rounded-[16px] bg-muted p-4">
                  <p className="text-[14px] font-medium">{r.label}</p>
                  <div className="mt-2 flex flex-wrap gap-1">{r.permissions.map((p) => <span key={p} className="rounded-full bg-card px-2 py-0.5 text-[11.5px] ring-1 ring-border">{d.data!.permissions.find((x) => x.key === p)?.label ?? p}</span>)}</div>
                </div>
              ))}
            </div>
          </Card>
          <ConfirmDialog question={question} onClose={() => setQuestion(null)} />
          {editing ? <StaffDialog data={d.data} staff={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(pin, name) => { d.reload(); if (pin) setSecret({ name, pin }); }} /> : null}
        </>
      ) : null}
    </div>
  );
}

function StaffDialog({ data, staff, onClose, onSaved }: { data: StaffData; staff: StaffData["staff"][number] | null; onClose: () => void; onSaved: (tempPassword: string | null, name: string) => void }) {
  const { me } = useSession();
  const [form, setForm] = useState({ login_id: staff?.login_id ?? "", display_name: staff?.display_name ?? "", email: staff?.email ?? "", branch_id: staff?.branch_id ?? me.branch.id, role: staff?.role ?? "laundry_operator", status: staff?.status ?? "active" });
  const [extra, setExtra] = useState<string[]>(staff?.extra_permissions ? staff.extra_permissions.split(",") : []);
  const [revoked, setRevoked] = useState<string[]>(staff?.revoked_permissions ? staff.revoked_permissions.split(",") : []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const roles = data.roles.filter((r) => data.central || r.role !== "central_super_admin");
  const bundle = new Set(data.roles.find((r) => r.role === form.role)?.permissions ?? []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogPopup className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>{staff ? "Edit staff member" : "Add staff member"}</DialogTitle><DialogDescription>{staff ? "Changing role, branch or status signs the person out everywhere." : "A one-time temporary PIN is shown after saving. Hand it over in person."}</DialogDescription></DialogHeader>
        <DialogPanel className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name" htmlFor="st-n"><Input id="st-n" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></Field>
            <Field label="Staff ID (used to sign in)" hint="Lowercase letters, digits, dots — e.g. priya.s" htmlFor="st-l"><Input id="st-l" value={form.login_id} onChange={(e) => setForm({ ...form, login_id: e.target.value.toLowerCase() })} disabled={!!staff} /></Field>
            <Field label="Role" htmlFor="st-r"><Select id="st-r" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{roles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}</Select></Field>
            <Field label="Branch" htmlFor="st-b"><Select id="st-b" value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })} disabled={!data.central}>{data.branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.code} · {b.name}</option>)}</Select></Field>
            <Field label="Email (optional)" htmlFor="st-e"><Input id="st-e" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Status" htmlFor="st-s"><Select id="st-s" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="active">active</option><option value="suspended">suspended</option></Select></Field>
          </div>
          <details className="rounded-[16px] bg-muted p-3">
            <summary className="cursor-pointer text-[13.5px] font-medium">Fine-tune permissions (optional)</summary>
            <div className="mt-2 grid max-h-64 gap-1 overflow-auto sm:grid-cols-2">
              {data.permissions.map((p) => {
                const inBundle = bundle.has(p.key);
                const effective = (inBundle && !revoked.includes(p.key)) || extra.includes(p.key);
                return (
                  <div key={p.key} className="rounded-[6.5px] px-2 py-1.5 hover:bg-card">
                    <SpringCheck
                      label={inBundle ? p.label : `${p.label} (extra)`}
                      checked={effective}
                      onChange={() => {
                        if (inBundle) setRevoked((r) => (r.includes(p.key) ? r.filter((x) => x !== p.key) : [...r, p.key]));
                        else setExtra((x) => (x.includes(p.key) ? x.filter((y) => y !== p.key) : [...x, p.key]));
                      }}
                      color="var(--foreground)" fillColor="var(--brand)" checkColor="var(--brand-foreground)" boxSize={18} boxRadius={5} fontSize={13} strike="none"
                    />
                  </div>
                );
              })}
            </div>
          </details>
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={async () => {
            setBusy(true); setError("");
            try {
              const r = await runOp<{ secret?: { temporary_pin: string } }>("staff.upsert", { ...form, ...(staff ? { staff_id: staff.staff_id } : {}), extra_permissions: extra, revoked_permissions: revoked });
              onSaved(r.result.secret?.temporary_pin ?? null, form.display_name);
              onClose();
            } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
          }}>Save</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
