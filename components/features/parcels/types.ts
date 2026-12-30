"use client";

import type { ParcelStage } from "@/lib/shared/parcel-status";

export interface ParcelRow {
  label_text?: string;
  unidentified?: boolean;
  parcel_id: string;
  recipient_member_id: string;
  received_at: string;
  received_by: string;
  stage: ParcelStage;
  available_from: string;
  holder: string;
  gate_location: string;
}
