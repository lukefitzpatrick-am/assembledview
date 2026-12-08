/**
 * Q105 (Luke, 8 Dec): My list is Luke's alone for 14 days from his first
 * reading, then every staff member with Tasks. Pure. Nobody presses
 * anything: the switch ships on, and the clock starts at the earliest
 * `ava_inbox_scans.first_scanned_at` (only Luke can read during the pilot),
 * so running 0137 before the code is live shortens nothing.
 */
import { parsePgTime } from "./myList"

const MY_LIST_PILOT_DAYS = 14
const PILOT_EMAILS = new Set(["luke.fitzpatrick@assembledmedia.com.au", "luke@assembledmedia.com.au"])

/** `firstRead`: the earliest first reading anyone made (null: nobody yet, so Luke only). */
export function myListOpenTo(email: string, firstRead: string | null, now: Date = new Date()): boolean {
  if (PILOT_EMAILS.has(email.toLowerCase())) return true
  if (!firstRead) return false
  const start = parsePgTime(firstRead).getTime()
  return !Number.isNaN(start) && now.getTime() >= start + MY_LIST_PILOT_DAYS * 86_400_000
}
