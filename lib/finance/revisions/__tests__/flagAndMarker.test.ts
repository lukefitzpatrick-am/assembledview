import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"

import { getTableConfig } from "drizzle-orm/pg-core"

import { billingRevisions } from "@/db/schema/billingRevisions"

test("0106 SQL, the Supabase run file and the Drizzle mirror have the same columns", () => {
  const root = process.cwd()
  const cols = (file: string) => {
    const sqlText = readFileSync(join(root, file), "utf8")
    const body = sqlText.slice(sqlText.indexOf("public.billing_revisions ("), sqlText.indexOf("CONSTRAINT billing_revisions_mode_check"))
    return [...body.matchAll(/^\s{4}([a-z_]+)\s+(bigint|integer|text|jsonb|timestamptz)/gm)].map((m) => m[1]).sort()
  }
  const mirror = getTableConfig(billingRevisions).columns.map((c) => c.name).sort()
  assert.deepEqual(cols("db/migrations/0106_billing_revisions.sql"), mirror)
  assert.deepEqual(cols("sql/supabase/2026-10-26_0106_billing_revisions_SUPABASE.sql"), mirror)
  assert.equal(mirror.length, 19)
})
