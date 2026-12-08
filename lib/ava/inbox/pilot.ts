/**
 * Q105 (Luke, 8 Dec): My list is Luke's alone for 14 days from the day 0137
 * was run, then every staff member with Tasks. Pure. Nobody presses anything:
 * the switch ships on, and the date comes from 0137's migration marker.
 */
import { parsePgTime } from "./myList"

export const MY_LIST_PILOT_DAYS = 14
const PILOT_EMAILS = new Set(["luke.fitzpatrick@assembledmedia.com.au", "luke@assembledmedia.com.au"])

/** `appliedAt`: when 0137 was run (null: not run, so nobody). */
export function myListOpenTo(email: string, appliedAt: string | null, now: Date = new Date()): boolean {
  if (!appliedAt) return false
  const start = parsePgTime(appliedAt).getTime()
  if (Number.isNaN(start)) return false
  return PILOT_EMAILS.has(email.toLowerCase()) || now.getTime() >= start + MY_LIST_PILOT_DAYS * 86_400_000
}
