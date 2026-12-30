"use client";

import { useState } from "react";
import { useSession } from "@/components/providers/SessionProvider";
import { Alert, Button } from "@/components/ui/primitives";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";

export interface Question {
  title: string;
  detail: string;
  /** Text on the button that goes ahead, e.g. "Remove". */
  action: string;
  run: () => void | Promise<unknown>;
}

/** Asks before doing something, in our own card (never the browser's grey box). If `run` throws, the message is shown here. */
export function ConfirmDialog({ question, onClose }: { question: Question | null; onClose: () => void }) {
  const { t } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => {
    setError("");
    onClose();
  };
  return (
    <Dialog open={!!question} onOpenChange={(o) => !o && !busy && close()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{question?.title}</DialogTitle>
          <DialogDescription>{question?.detail}</DialogDescription>
        </DialogHeader>
        {error ? <DialogPanel><Alert tone="danger">{error}</Alert></DialogPanel> : null}
        <DialogFooter>
          <Button size="lg" variant="outline" disabled={busy} onClick={close}>{t("common.cancel")}</Button>
          <Button
            size="lg"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await question?.run();
                close();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {question?.action}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
