"use client";


export type Mode = "intake" | "return";

interface Entry {
  entry_id: string;
  member_id: string;
  name: string;
  count: number;
  status: "ready" | "pending";
  code?: string;
  reason?: string;
  unchecked?: boolean;
}

export interface Draft {
  mode: Mode;
  cycleId: string;
  floorId: string;
  room: string;
  entries: Entry[];
  attempts: Record<string, number>;
}

export interface Context {
  floors: Array<{ floor_id: string; label: string }>;
  cycles: Array<{ cycle_id: string; label: string; collection_date: string; expected_return_date: string }>;
}

export interface PendingResult {
  entry_id: string;
  member_id: string;
  count: number;
  code: string;
  message: string;
  intake_id?: string;
  existing_count?: number;
}

export const entryId = () => crypto.randomUUID().slice(0, 12);
