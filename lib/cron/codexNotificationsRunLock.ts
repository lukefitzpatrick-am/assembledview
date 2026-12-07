import { getClient } from "@/db"
import {
  createPostgresAdvisoryRunLock,
  type AdvisoryLockSql,
  type PartnerIngestRunLock,
} from "@/lib/partner-ingest/runLock"

/** Lock key: `hashtextextended(CODEX_NOTIFICATIONS_LOCK_NAME, 0)`. */
export const CODEX_NOTIFICATIONS_LOCK_NAME = "assembledview:codex-notifications"

/**
 * C-242: one Codex notifications run at a time. A manual run at the same time
 * as the cron would otherwise send a second digest (a later run sends nothing
 * twice: each notification carries `email_digest_at`). Same transaction-scoped
 * Postgres advisory lock as the partner ingest (`lib/partner-ingest/runLock.ts`).
 */
export function codexNotificationsRunLock(): PartnerIngestRunLock {
  return createPostgresAdvisoryRunLock(getClient() as unknown as AdvisoryLockSql, CODEX_NOTIFICATIONS_LOCK_NAME)
}
