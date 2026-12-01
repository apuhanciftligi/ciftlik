/**
 * Daily Aras Kargo status sync (Vercel Cron, vercel.json). Moves sent cargo
 * orders to "Kargolandı" / "Teslim edildi" from Aras's status service; the
 * admin's "Aras durumlarını güncelle" button runs the same sync on demand.
 * Vercel sends "Authorization: Bearer $CRON_SECRET"; without the secret
 * configured every call is refused. No user session here, so the sync runs
 * on the service-role client and audits with no actor.
 */
import { revalidatePath } from "next/cache";

import {
  isArasSyncEnabled,
  syncArasStatusAs,
} from "@/features/cargo/application/sync-aras-status";
import { isAuthorizedCron } from "@/shared/cron-auth";
import { logger } from "@/shared/logger";
import { getSupabaseAdminClient } from "@/shared/supabase/admin";
import { runWithSupabaseClient } from "@/shared/supabase/request-client";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request.headers.get("authorization"))) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!isArasSyncEnabled()) {
    return Response.json({ skipped: "not_configured" });
  }

  const result = await runWithSupabaseClient(getSupabaseAdminClient(), () =>
    syncArasStatusAs({ id: null }),
  );
  if (!result.ok) {
    // The message may quote Aras's reply; keep it out of logs and the response.
    logger.error({ code: result.error.code }, "aras_status_cron_failed");
    return Response.json({ error: result.error.code }, { status: 502 });
  }

  if (result.value.shipped > 0 || result.value.delivered > 0) {
    revalidatePath("/kargo");
    revalidatePath("/orders");
  }
  return Response.json(result.value);
}
