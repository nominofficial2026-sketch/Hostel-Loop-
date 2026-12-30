"use client";

import { Loading } from "@/components/ui/Loading";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Lock, Plus } from "lucide-react";
import { useSession } from "@/components/providers/SessionProvider";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, PageHeader, SectionTitle, Textarea } from "@/components/ui/primitives";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import { runOp, ApiError } from "@/lib/client/api";
import { useData } from "@/lib/client/useData";
import { formatDate } from "@/lib/client/format";
import { StaleBanner } from "@/components/features/common";
import GlideSelect from "@/components/reactbits/GlideSelect";
import HoldButton from "@/components/reactbits/HoldButton";
import { cn } from "@/lib/utils";

interface CycleRow {
  cycle_id: string;
  label: string;
  status: string;
  collection_date: string;
  expected_return_date: string;
}
interface Progress {
  cycle: CycleRow & { opened_at: string; closed_at: string };
  rooms: Array<{ floor: string; room: string; students: number; intake: number; returned: number; outstandingStudents: number; outstandingQty: number }>;
  totals: { students: number; intake: number; returned: number; outstandingStudents: number };
  outstanding: Array<{ member_id: string; room: string; floor: string; intake: number; returned: number | null }>;
  canClose: boolean;
  openConflicts: number;
}

export function LaundryCycles() {
  const { t, can } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const cycles = useData<CycleRow[]>("/api/data/cycles");
  const selected = params.get("cycle") ?? cycles.data?.find((c) => c.status === "open")?.cycle_id ?? cycles.data?.[0]?.cycle_id ?? "";
  const progress = useData<Progress>(selected ? `/api/data/cycle?id=${selected}` : null, { pollMs: 30_000 });
  const roomFilter = params.get("room") ?? "";
  const [openNew, setOpenNew] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState("");

  return (
    <div className="hl-fade-up">
      <PageHeader
        title={t("laundry.progress")}
        subtitle="Clothes taken in and given back, room by room. A round closes only when every student got back exactly what they gave."
        actions={
          <>
            {cycles.data?.length ? (
              <GlideSelect
                ariaLabel={t("laundry.cycle")}
                value={selected}
                onChange={(v) => router.replace(`/laundry/cycles?cycle=${v}`)}
                options={cycles.data.map((c) => ({ value: c.cycle_id, label: c.label, tag: c.status === "closed" ? "closed" : "open" }))}
                showTags
                align="right"
                radius={9.5}
                accentColor="var(--brand)"
                surfaceColor="var(--card)"
                highlightColor="var(--secondary)"
                textColor="var(--foreground)"
              />
            ) : null}
            {can("laundry.cycle.manage") ? (
              <Button onClick={() => setOpenNew(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Open cycle
              </Button>
            ) : null}
          </>
        }
      />
      <StaleBanner stale={progress.stale} at={progress.at} />
      {!cycles.data ? <Loading /> : cycles.data.length === 0 ? <EmptyState title="No laundry cycles yet" text={can("laundry.cycle.manage") ? "Open the first cycle when clothes are collected." : t("laundry.noCycle")} /> : null}
      {progress.data ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-[12.5px] text-muted-foreground">Status</p>
              <p className="mt-1">
                <Badge tone={progress.data.cycle.status === "open" ? "info" : "muted"} dot>
                  {progress.data.cycle.status}
                </Badge>
              </p>
              <p className="mt-2 text-[12px] text-muted-foreground">
                Collected {formatDate(progress.data.cycle.collection_date)} · expected {formatDate(progress.data.cycle.expected_return_date)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[12.5px] text-muted-foreground">{t("laundry.studentsEntered")}</p>
              <p className="hl-display mt-1 text-[20px] md:text-[28px]">{progress.data.totals.students}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[12.5px] text-muted-foreground">
                {t("dash.laundryIn")} / {t("dash.laundryOut")}
              </p>
              <p className="hl-display mt-1 text-[20px] md:text-[28px]">
                {progress.data.totals.intake} <span className="text-muted-foreground">/</span> {progress.data.totals.returned}
              </p>
            </Card>
            <Card className={cn("p-4", progress.data.totals.outstandingStudents ? "ring-1 ring-warning/40" : "")}>
              <p className="text-[12.5px] text-muted-foreground">{t("dash.outstanding")}</p>
              <p className="hl-display mt-1 text-[20px] md:text-[28px]">{progress.data.totals.outstandingStudents}</p>
              <p className="text-[12px] text-muted-foreground">{t("common.students")}</p>
            </Card>
          </div>

          {can("laundry.cycle.manage") && progress.data.cycle.status === "open" ? (
            <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[14px] font-medium">Close this cycle</p>
                <p className="text-[13px] text-muted-foreground">
                  {progress.data.canClose ? "Every student has an exact return. The cycle can be closed." : progress.data.openConflicts ? `${progress.data.openConflicts} offline conflict(s) must be resolved first.` : `${progress.data.totals.outstandingStudents} student(s) still outstanding.`}
                </p>
                {closeError ? <p className="mt-1 text-[13px] font-medium text-destructive">{closeError}</p> : null}
              </div>
              {/* React Bits HoldButton: closing a round is final, so it takes a deliberate press-and-hold. */}
              <HoldButton
                disabled={!progress.data.canClose || closing}
                holdTime={1400}
                size="md"
                radius={999}
                backgroundColor="var(--secondary)"
                fillColor="var(--foreground)"
                textColor="var(--foreground)"
                fillTextColor="var(--background)"
                icon={<Lock className="h-4 w-4" aria-hidden="true" />}
                doneLabel="Closed"
                onHold={async () => {
                  setClosing(true);
                  setCloseError("");
                  try {
                    await runOp("laundry.cycle.close", { cycle_id: selected });
                    toastManager.add({ title: "Cycle closed", type: "success" });
                    progress.reload();
                    cycles.reload();
                  } catch (e) {
                    setCloseError((e as Error).message);
                  } finally {
                    setClosing(false);
                  }
                }}
              >
                Hold to close
              </HoldButton>
            </Card>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <Card className="overflow-hidden">
              <div className="p-5 pb-3">
                <SectionTitle title="Rooms" subtitle={roomFilter ? `Filtered: room ${roomFilter}` : undefined} />
              </div>
              {progress.data.rooms.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="No intake recorded in this cycle yet" />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="hl-table">
                    <thead>
                      <tr>
                        <th>{t("common.floor")}</th>
                        <th>{t("common.room")}</th>
                        <th className="text-right">{t("common.students")}</th>
                        <th className="text-right">In</th>
                        <th className="text-right">Back</th>
                        <th className="text-right">{t("dash.outstanding")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {progress.data.rooms
                        .filter((r) => !roomFilter || r.room === roomFilter)
                        .map((r) => (
                          <tr key={`${r.floor}-${r.room}`}>
                            <td>{r.floor}</td>
                            <td className="font-medium">{r.room}</td>
                            <td className="text-right">{r.students}</td>
                            <td className="text-right">{r.intake}</td>
                            <td className="text-right">{r.returned}</td>
                            <td className="text-right">{r.outstandingStudents ? <Badge tone="warn">{r.outstandingStudents} · {r.outstandingQty}</Badge> : <Badge tone="ok">Done</Badge>}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card className="p-5">
              <SectionTitle title={`${t("dash.outstanding")} · ${t("common.students")}`} subtitle="Shown until each return matches its intake exactly." />
              {progress.data.outstanding.length === 0 ? (
                <p className="text-[13.5px] text-muted-foreground">None.</p>
              ) : (
                <ul className="max-h-[420px] space-y-1.5 overflow-auto">
                  {progress.data.outstanding.map((o) => (
                    <li key={o.member_id} className="flex items-center justify-between rounded-[16px] bg-muted px-3 py-2 text-[13.5px]">
                      <span>
                        <b>{o.member_id}</b>
                        <span className="text-muted-foreground"> · {t("common.room")} {o.room}</span>
                      </span>
                      <span className="font-medium">{o.returned === null ? `${o.intake} out` : `${o.returned}/${o.intake}`}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      ) : selected && progress.loading ? (
        <Loading className="min-h-[30dvh]" />
      ) : null}
      <NewCycleDialog
        open={openNew}
        onOpenChange={setOpenNew}
        onCreated={(id) => {
          cycles.reload();
          router.replace(`/laundry/cycles?cycle=${id}`);
        }}
      />
    </div>
  );
}

function NewCycleDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [label, setLabel] = useState("");
  const [date, setDate] = useState(today);
  const [expected, setExpected] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Open a laundry cycle</DialogTitle>
          <DialogDescription>Collection days differ by branch. Leave the expected return empty to use the branch&apos;s usual turnaround.</DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-4">
          <Field label="Name" hint="For example the collection day." htmlFor="cy-label">
            <Input id="cy-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Friday collection" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Collection date" htmlFor="cy-date">
              <Input id="cy-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Expected return (optional)" htmlFor="cy-exp">
              <Input id="cy-exp" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
            </Field>
          </div>
          <Field label="Notes (optional)" htmlFor="cy-notes">
            <Textarea id="cy-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={busy}
            disabled={!label.trim() || !date}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const r = await runOp<{ cycle_id: string }>("laundry.cycle.open", { label, collection_date: date, expected_return_date: expected, notes });
                toastManager.add({ title: "Cycle opened", type: "success" });
                onOpenChange(false);
                onCreated(r.result.cycle_id);
              } catch (e) {
                setError(e instanceof ApiError ? e.message : "Could not open the cycle.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Open cycle
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
