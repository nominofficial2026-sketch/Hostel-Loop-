"use client";

import { useState } from "react";
import { useSession } from "@/components/providers/SessionProvider";
import { Alert, Button, Field, Input } from "@/components/ui/primitives";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import { runOp } from "@/lib/client/api";

export function RenameDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup>{open ? <RenameForm onClose={onClose} /> : null}</DialogPopup>
    </Dialog>
  );
}

function RenameForm({ onClose }: { onClose: () => void }) {
  const { me, t, refreshMe } = useSession();
  const [name, setName] = useState(me.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clean = name.trim().replace(/\s+/g, " ");
  return (
    <form
      className="contents"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await runOp("staff.rename", { display_name: clean });
          await refreshMe();
          toastManager.add({ title: t("profile.nameSaved"), type: "success" });
          onClose();
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("profile.rename")}</DialogTitle>
        <DialogDescription>{t("profile.renameHint")}</DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <Field label={t("profile.name")} htmlFor="display-name">
          <Input id="display-name" autoFocus autoComplete="name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {error ? <Alert tone="danger" className="mt-3">{error}</Alert> : null}
      </DialogPanel>
      <DialogFooter>
        <Button type="button" size="lg" variant="outline" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
        <Button type="submit" size="lg" loading={busy} disabled={clean.length < 2 || clean === me.name}>{t("common.save")}</Button>
      </DialogFooter>
    </form>
  );
}
