/**
 * Shared bits of the campaign follow routes: the caller's email from the
 * staff gate, and the answer before migration 0138 runs.
 */
import { NextResponse } from "next/server"

import { followIdentity } from "@/lib/campaignFollows/store.server"

/** The staff login's follow address (`followIdentity`), or "" when the session has no email. */
export async function followerEmail(gate: { session: { user?: { email?: unknown } } | null }): Promise<string> {
  const login = gate.session?.user?.email
  return typeof login === "string" ? followIdentity(login) : ""
}

export const NO_EMAIL_RESPONSE = () =>
  NextResponse.json({ error: "Your sign-in has no email. Sign in again to follow campaigns." }, { status: 401 })

export const FOLLOWS_NOT_READY_RESPONSE = () =>
  NextResponse.json(
    { error: "Following campaigns needs a database update (0138).", code: "FOLLOWS_NOT_READY" },
    { status: 503 },
  )
