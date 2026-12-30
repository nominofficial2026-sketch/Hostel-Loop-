import type { OperationType } from "@/lib/shared/validation";
import * as laundry from "../domain/laundry";
import * as parcels from "../domain/parcels";
import * as students from "../domain/students";
import * as supervision from "../domain/supervision";
import * as admin from "../domain/admin";
import { archiveExport } from "../domain/archive";
import type { OpHandler } from "./types";

/** Every mutation the application can perform. There is no other write path. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const HANDLERS: Record<OperationType, OpHandler<any, any, any>> = {
  "laundry.cycle.open": laundry.cycleOpen,
  "laundry.cycle.close": laundry.cycleClose,
  "laundry.intake.submitRoom": laundry.intakeSubmitRoom,
  "laundry.return.submitRoom": laundry.returnSubmitRoom,
  "laundry.intake.correct": laundry.intakeCorrect,
  "laundry.lost.report": laundry.lostReport,
  "laundry.lost.resolve": laundry.lostResolve,
  "parcel.register": parcels.register,
  "parcel.correct": parcels.correct,
  "parcel.assign": parcels.assign,
  "parcel.photo.hold": parcels.photoHold,
  "parcel.photo.add": parcels.photoAdd,
  "parcel.batch.create": parcels.batchCreate,
  "parcel.batch.cancel": parcels.batchCancel,
  "parcel.batch.carry": parcels.batchCarry,
  "parcel.batch.accept": parcels.batchAccept,
  "parcel.release": parcels.release,
  "parcel.collect": parcels.collect,
  "parcel.handover.create": parcels.handoverCreate,
  "parcel.handover.accept": parcels.handoverAccept,
  "parcel.handover.decline": parcels.handoverDecline,
  "parcel.handover.return": parcels.handoverReturn,
  "exception.note": supervision.exceptionNote,
  "conflict.resolve": supervision.conflictResolve,
  "notification.resolve": supervision.notificationResolve,
  "student.upsert": students.upsert,
  "student.import.commit": students.importCommit,
  "settings.update": admin.settingsUpdate,
  "floor.upsert": admin.floorUpsert,
  "staff.upsert": admin.staffUpsert,
  "staff.resetPin": admin.staffResetPin,
  "staff.unlock": admin.staffUnlock,
  "staff.language": admin.staffLanguage,
  "staff.rename": admin.staffRename,
  "staff.appearance": admin.staffAppearance,
  "staff.changePin": admin.staffChangePin,
  "device.remove": admin.deviceRemove,
  "branch.upsert": admin.branchUpsert,
  "rolePermissions.update": admin.rolePermissionsUpdate,
  "archive.export": archiveExport,
};
