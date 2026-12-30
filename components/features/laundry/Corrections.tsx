"use client";

import { Mode } from "./types";
import { useSession } from "@/components/providers/SessionProvider";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Alert, Button, Card, Field, Input, Textarea } from "@/components/ui/primitives";
import { toastManager } from "@/components/ui/toast";
import { runOp } from "@/lib/client/api";
import { formatTime } from "@/lib/client/format";
import { CheckCircle2, Pencil } from "lucide-react";
import { useMemo, useState } from "react";

export function CorrectionButton({ intakeId, onDone }: { intakeId: string; onDone: () => void }) {
  const { t } = useSession();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="lg" onClick={() => setOpen(true)}>
        <Pencil className="h-4 w-4" aria-hidden="true" /> {t("laundry.yesCorrect")}
      </Button>
      <CorrectionDialog open={open} onOpenChange={setOpen} intakeId={intakeId} onDone={onDone} />
    </>
  );
}

function CorrectionDialog({ open, onOpenChange, intakeId, onDone, current }: { open: boolean; onOpenChange: (o: boolean) => void; intakeId: string; onDone: () => void; current?: { member_id: string; count: number } }) {
  const { t } = useSession();
  const [count, setCount] = useState(current ? String(current.count) : "");
  const [member, setMember] = useState(current?.member_id ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{t("laundry.yesCorrect")}</DialogTitle>
          <DialogDescription>{t("laundry.correctionWindow")} The original value is kept in the history.</DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-4">
          <Field label={t("laundry.countClothes")} htmlFor="corr-count">
            <Input id="corr-count" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, "").slice(0, 3))} className="h-14 font-display text-[22px] md:text-[28px] uppercase leading-none" />
          </Field>
          {current ? (
            <Field label={t("common.memberId")} htmlFor="corr-member">
              <Input id="corr-member" value={member} onChange={(e) => setMember(e.target.value.toUpperCase())} />
            </Field>
          ) : null}
          <Field label={t("laundry.reason")} htmlFor="corr-reason">
            <Textarea id="corr-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Recounted the bag" />
          </Field>
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const payload: Record<string, unknown> = { intake_id: intakeId, reason };
                if (count) payload.count = Number(count);
                if (current && member && member !== current.member_id) payload.member_id = member;
                await runOp("laundry.intake.correct", payload);
                toastManager.add({ title: "Correction saved", type: "success" });
                onOpenChange(false);
                onDone();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function RoomServerEntries({ mode, data, reload }: { mode: Mode; data: Array<{ intake_id: string; member_id: string; display_name: string; count: number; returned: number | null; recorded_at: string; correctable: boolean }> | null; reload: () => void; staffName: string }) {
  const { t } = useSession();
  const [editing, setEditing] = useState<{ intake_id: string; member_id: string; count: number } | null>(null);
  const rows = useMemo(() => data ?? [], [data]);
  if (!rows.length) return null;
  return (
    <Card className="p-5">
      <h2 className="mb-3 font-display text-[18px] md:text-[24px] uppercase leading-none">{t("laundry.alreadyInRoom")}</h2>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.intake_id} className="flex items-center gap-3 rounded-[16px] px-2 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{r.member_id}</span>
              <span className="block truncate text-[12px] text-muted-foreground">
                {mode === "intake" ? `${r.count} ${t("common.clothes")} · ${formatTime(r.recorded_at)}` : r.returned !== null ? `✓ ${t("parcel.handedOver")}` : t("dash.outstanding")}
              </span>
            </span>
            {mode === "intake" && r.correctable ? (
              <Button size="sm" variant="soft" onClick={() => setEditing({ intake_id: r.intake_id, member_id: r.member_id, count: r.count })}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Fix
              </Button>
            ) : mode === "return" && r.returned !== null ? (
              <CheckCircle2 className="h-4 w-4 text-success" aria-label="Returned" />
            ) : null}
          </li>
        ))}
      </ul>
      {editing ? <CorrectionDialog open onOpenChange={(o) => !o && setEditing(null)} intakeId={editing.intake_id} current={editing} onDone={reload} /> : null}
    </Card>
  );
}
