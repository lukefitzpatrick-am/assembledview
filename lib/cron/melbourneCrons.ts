/**
 * S31: the only crons held to a fixed Melbourne time. Vercel crons are UTC,
 * so each one has an AEDT slot and an AEST slot in `vercel.json` (one hour
 * apart) and acts only on the run that falls in its Melbourne hour.
 * finance-pre-run, finance-run, finance-lock and true-up also run at fixed
 * Sydney times with two slots, behind their own window guards (PC5
 * `lib/finance/periods/sydneyClock`, T10); not moved here yet (RELFIX1).
 * Every other cron keeps one UTC slot and moves an hour with daylight saving.
 * `melbourneCrons.b49.test.ts` checks `vercel.json` holds both slots.
 */
import { melbourneParts } from "@/lib/dates/melbourne"

export const MELBOURNE_CRONS = [
  // The 08:30 task digest (Codex reminders and email digest, B41).
  { path: "/api/cron/codex-notifications", melbourneTime: "08:30" },
  // The morning pacing refresh, at the time it ran in AEDT (21:00 UTC), after
  // the 07:25 warehouse refresh (TSK_ROOT_DAILY_REFRESH, Q460); the retry stays half an hour behind it.
  { path: "/api/cron/pacing-portfolio", melbourneTime: "08:00" },
  { path: "/api/cron/pacing-portfolio?retry=1", melbourneTime: "08:30" },
  // Roz (Site Watch) queues the daily scan of client websites.
  { path: "/api/cron/site-watch-enqueue", melbourneTime: "06:00" },
  // Archives the Team of a client archived 60 days ago (Q708).
  { path: "/api/cron/client-team-archive", melbourneTime: "07:00" },
  // Partner files (Q460): the Channel Factory email lands about 10:05; the
  // Snowflake graph re-runs at 10:25 to carry it into pacing the same day.
  { path: "/api/cron/partner-ingest", melbourneTime: "10:15" },
] as const

export type MelbourneCronPath = (typeof MELBOURNE_CRONS)[number]["path"]

/** True when `now` is in the Melbourne hour of that cron's declared time. */
export function isMelbourneCronHour(path: MelbourneCronPath, now: Date): boolean {
  const entry = MELBOURNE_CRONS.find((c) => c.path === path)!
  return melbourneParts(now).hour === Number(entry.melbourneTime.slice(0, 2))
}
