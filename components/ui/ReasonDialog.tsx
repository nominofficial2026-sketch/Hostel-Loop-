"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/components/providers/SessionProvider";
import { Alert, Button, Textarea } from "@/components/ui/primitives";
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";

/** Asks "why?" in our own card (never the browser's grey prompt). `onSubmit` may throw: the message is shown and the text kept. */
export function ReasonDialog({ open, title, start = "", onClose, onSubmit }: { open: boolean; title: string; start?: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const { t } = useSession();
  const [reason, setReason] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) {
      setReason(start);
      setError("");
    }
  }, [open, start]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <DialogPanel>
          <Textarea aria-label={t("job.why")} placeholder={t("job.why")} value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-28 text-[16px]" />
          {error ? <Alert tone="danger" className="mt-3">{error}</Alert> : null}
        </DialogPanel>
        <DialogFooter>
          <Button size="xl" className="w-full" disabled={!reason.trim()} loading={busy} onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onSubmit(reason.trim());
              onClose();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}>{t("common.done")}</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
