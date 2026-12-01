/**
 * Vercel Cron sends "Authorization: Bearer $CRON_SECRET". Without the secret
 * configured every call is refused. Constant-time compare.
 */
import "server-only";

import { timingSafeEqual } from "node:crypto";

import { env } from "@/shared/env";

export function isAuthorizedCron(header: string | null): boolean {
  const secret = env.CRON_SECRET;
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
