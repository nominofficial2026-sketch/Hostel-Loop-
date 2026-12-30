"use client";

import { ParcelRow } from "./types";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Alert, Button, Field } from "@/components/ui/primitives";
import { toastManager } from "@/components/ui/toast";
import { apiUpload, newOperationId, runOp } from "@/lib/client/api";
import { useState } from "react";
import { CameraCapture } from "./CameraCapture";
import { ParcelPhoto } from "@/components/features/common";

export function AssignDialog({ parcel, onClose, onDone }: { parcel: ParcelRow; onClose: () => void; onDone: () => void }) {
  const [member, setMember] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Assign recipient · {parcel.parcel_id}</DialogTitle>
          <DialogDescription>Label reads “{parcel.label_text}”. Check the hostel register before assigning. This is recorded in the custody history.</DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-3">
          <ParcelPhoto parcelId={parcel.parcel_id} className="aspect-[4/3] w-full" />
          <Field label="Member ID" htmlFor="as-m">
            <input id="as-m" className="hl-input mono" value={member} onChange={(e) => setMember(e.target.value.toUpperCase())} />
          </Field>
          <Field label="How was it verified?" htmlFor="as-n">
            <input id="as-n" className="hl-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Matched name and room in hostel register" />
          </Field>
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!member || note.trim().length < 3} onClick={async () => {
            setBusy(true);
            try { await runOp("parcel.assign", { parcel_id: parcel.parcel_id, member_id: member, note }); toastManager.add({ title: "Recipient assigned", type: "success" }); onDone(); onClose(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
          }}>Assign</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function AddPhotoDialog({ parcel, onClose, onDone }: { parcel: ParcelRow; onClose: () => void; onDone: () => void }) {
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Add photo · {parcel.parcel_id}</DialogTitle>
          <DialogDescription>Take a clear photo of the whole package.</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <CameraCapture value={photo} onChange={setPhoto} />
          {error ? <Alert tone="danger" className="mt-3">{error}</Alert> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!photo} onClick={async () => {
            setBusy(true);
            try {
              const form = new FormData();
              form.append("file", photo!, "parcel.jpg");
              form.append("client_key", newOperationId());
              const up = await apiUpload<{ ref: string }>("/api/photos", form);
              await runOp("parcel.photo.add", { parcel_id: parcel.parcel_id, photo_ref: up.ref });
              toastManager.add({ title: "Photo added", type: "success" });
              onDone();
              onClose();
            } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
          }}>Save photo</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
