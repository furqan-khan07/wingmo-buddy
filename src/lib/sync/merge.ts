import type { Tone } from "../ai/prompts";
import type { PlanInput } from "../planner/plan";
import { mergeTxns, type Txn } from "../statements/transactions";
import type { ImportedFile } from "../store/db";

/** Everything that goes into the encrypted backup. The AI activity log and device settings stay local. */
export type SyncedData = {
  v: 1;
  txns: Txn[];
  files: ImportedFile[];
  plan: PlanInput | null;
  tone: Tone;
};

export function isEmptyData(d: SyncedData): boolean {
  return d.txns.length === 0 && !d.plan?.terms.length;
}

/**
 * Combines two copies of your data (this device and the backup, or two
 * devices that both changed). Transactions are unioned by id, and where both
 * have a row, `primary`'s copy wins, so a category you just fixed on this
 * device sticks. The plan is `primary`'s unless it has none.
 */
export function mergeData(primary: SyncedData, secondary: SyncedData): SyncedData {
  const files = new Map<string, ImportedFile>();
  for (const f of [...secondary.files, ...primary.files]) files.set(f.name, f);
  return {
    v: 1,
    txns: mergeTxns(primary.txns, secondary.txns),
    files: [...files.values()],
    plan: primary.plan?.terms.length ? primary.plan : secondary.plan ?? primary.plan,
    tone: primary.tone,
  };
}

/** Cheap equality for "has anything changed since the last sync?". */
export function fingerprint(d: SyncedData): string {
  return JSON.stringify(d);
}
