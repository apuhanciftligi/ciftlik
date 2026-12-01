"use server";

/**
 * "Aras durumlarını güncelle" Server Action: admin only. Runs the same sync
 * as the daily cron, as the signed-in admin (RLS applies; the admin is the
 * audited actor), and reports what changed.
 */
import { revalidatePath } from "next/cache";

import { assertAdmin } from "@/features/auth/application/assert-admin";
import {
  syncArasStatusAs,
  type ArasSyncSummary,
} from "@/features/cargo/application/sync-aras-status";

export type SyncArasStatusActionState =
  | { status: "success"; summary: ArasSyncSummary }
  | { status: "error"; message: string };

export async function syncArasStatusAction(): Promise<SyncArasStatusActionState> {
  const admin = await assertAdmin();
  if (!admin.ok) return { status: "error", message: admin.error.message };

  const result = await syncArasStatusAs(admin.value);
  if (!result.ok) return { status: "error", message: result.error.message };

  revalidatePath("/kargo");
  revalidatePath("/orders");
  return { status: "success", summary: result.value };
}
