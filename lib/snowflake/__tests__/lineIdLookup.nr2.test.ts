/**
 * NR2 (C-459): the four views that find a plan line id in a platform name use
 * the published lookup (the same rule as lib/mediaplan/lineIdInName.ts), never
 * the old 3 to 6 letter MBA pattern, and the migration holds the views' text.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const MART = join(here, "../../../sql/snowflake/mart")
const read = (rel: string) => readFileSync(join(MART, rel), "utf8")

const MIGRATION = "migrations/2026-11-29_NR2_line_id_lookup_ACCOUNTADMIN.sql"
const VIEWS = {
  VW_PACING_DV360: "views/vw_pacing_dv360.sql",
  VW_PACING_TABOOLA: "views/vw_pacing_taboola.sql",
  VW_PLATFORM_SPEND_LINE_MONTH: "views/vw_platform_spend_line_month.sql",
  VW_PLATFORM_SPEND_LINE_DAY: "views/vw_platform_spend_line_day.sql",
} as const

function createBlock(sql: string, view: string): string {
  const m = new RegExp(`create or replace view (ASSEMBLEDVIEW\\.MART\\.)?${view}\\b`, "i").exec(sql)
  assert.ok(m, `no CREATE for ${view}`)
  const lastGrant = sql.lastIndexOf(`GRANT SELECT ON VIEW ASSEMBLEDVIEW.MART.${view}`)
  assert.ok(lastGrant > m.index, `no GRANT for ${view}`)
  return sql.slice(m.index, sql.indexOf(";", lastGrant) + 1)
}

/** The lookup CTEs, case and spacing folded, from published_ids to the end of name_hit. */
function lookupCtes(block: string): string {
  const start = block.search(/published_ids as \(/i)
  const end = block.search(/group by g\.nm\n\)/i)
  assert.ok(start > 0 && end > start, "lookup CTE markers")
  return block
    .slice(start, end)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/from \(select distinct .*?\) n,/, "from (<names>) n,")
}

describe("NR2 line id lookup in the Snowflake views", () => {
  for (const [view, file] of Object.entries(VIEWS)) {
    it(`${view}: the migration holds the views file text`, () => {
      assert.equal(createBlock(read(MIGRATION), view), createBlock(read(file), view))
    })

    it(`${view}: no 3 to 6 letter MBA rule, and the lookup decides`, () => {
      const block = createBlock(read(file), view)
      assert.doesNotMatch(block, /\[a-z\]\{3,6\}/)
      assert.match(block, /XANO_LINE_ITEMS_SNAPSHOT/)
      assert.match(block, /split_to_table\(regexp_replace\(n\.nm, '\[\^a-z0-9\]\+', ' '\), ' '\)/i)
      assert.match(block, /when h\.n = 1 then h\.id/i) // one published segment wins
      assert.match(block, /when h\.n > 1 then/i) // ambiguous: the platform key, never a guess
      assert.match(block, /'\^\(\[a-z\]\[a-z0-9\]\*\[0-9\]\{3\}\(prod\|[a-z|]+\)\[0-9\]\+\)\[a-z\]', 1, 1, 'e', 1\)/i) // glued suffix, as lineIdInName.ts
      assert.match(block, /where t\.value <> ''/i) // a trailing separator gives no empty segment
      assert.match(block, /XANO_LINE_ITEMS_SNAPSHOT where trim\(line_item_id\) <> ''/i)
    })
  }

  it("the four views share one lookup", () => {
    const texts = Object.entries(VIEWS).map(([view, file]) => lookupCtes(createBlock(read(file), view)))
    for (const t of texts) assert.equal(t, texts[0])
  })

  it("the migration only replaces views and grants; checks are commented out", () => {
    const live = read(MIGRATION)
      .split("\n")
      .filter((l) => l.trim() && !l.trim().startsWith("--"))
      .join("\n")
    assert.doesNotMatch(live, /\b(DELETE|UPDATE|INSERT|MERGE|DROP|TRUNCATE|ALTER)\b/i)
    assert.equal((live.match(/create or replace view/gi) ?? []).length, 4)
  })

  it("the history step moves only unmatched rows with no active map row, after a backup", () => {
    const sql = read("migrations/2026-11-29_NR2b_pacing_fact_history_ACCOUNTADMIN.sql")
    assert.match(sql, /CLONE ASSEMBLEDVIEW\.MART\.PACING_FACT;/)
    assert.ok(sql.indexOf("CLONE") < sql.indexOf("UPDATE ASSEMBLEDVIEW.MART.PACING_FACT"))
    assert.match(sql, /LOWER\(TRIM\(f\.line_item_id\)\) NOT IN \(SELECT LOWER\(TRIM\(line_item_id\)\) FROM ASSEMBLEDVIEW\.MART\.XANO_LINE_ITEMS_SNAPSHOT\)/)
    assert.match(sql, /AND NOT EXISTS \(SELECT 1 FROM ASSEMBLEDVIEW\.MART\.LINE_ITEM_LABEL_MAP m WHERE m\.is_active/)
    assert.match(sql, /f\.date_day < DATEADD\(day, -14, CURRENT_DATE\(\)\)/)
  })
})
