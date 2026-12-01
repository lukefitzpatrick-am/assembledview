/**
 * NR4 (naming decision D2, C-480): the six last segment views find the line id with
 * the published lookup (one published segment wins, else the last segment as before),
 * and the migration holds the views' text.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const MART = join(here, "../../../sql/snowflake/mart")
const read = (rel: string) => readFileSync(join(MART, rel), "utf8")

const MIGRATION = "migrations/2026-12-01_NR4_last_segment_lookup_ACCOUNTADMIN.sql"
const VIEWS = {
  VW_PACING_META: "views/vw_pacing_meta.sql",
  VW_PACING_TIKTOK: "views/vw_pacing_tiktok.sql",
  VW_PACING_REDDIT: "views/vw_pacing_reddit.sql",
  VW_PACING_PINTEREST: "views/vw_pacing_pinterest.sql",
  VW_PACING_CM360: "views/vw_pacing_cm360.sql",
  VW_PACING_GOOGLE_SEARCH_DAILY: "views/vw_pacing_google_search_daily.sql",
} as const

/** From CREATE to the end of the view's statement (the lookup's final join line). */
function createBlock(sql: string, view: string): string {
  const m = new RegExp(`create or replace view ${view}\\b`, "i").exec(sql)
  assert.ok(m, `no CREATE for ${view}`)
  const end = sql.indexOf("left join nr_name_hit h on h.nm = lower(trim(b.LINE_ITEM_NAME));", m.index)
  assert.ok(end > m.index, `no lookup join for ${view}`)
  return sql.slice(m.index, end)
}

const lookup = (block: string) => block.slice(block.indexOf("nr_published_ids as ("), block.indexOf("select\n  b.CHANNEL"))

describe("NR4 last segment lookup", () => {
  for (const [view, file] of Object.entries(VIEWS)) {
    it(`${view}: the migration holds the views file text`, () => {
      assert.equal(createBlock(read(MIGRATION), view), createBlock(read(file), view))
    })
    it(`${view}: one published segment wins, else the last segment as before`, () => {
      const block = createBlock(read(file), view)
      assert.match(block, /COPY GRANTS/)
      assert.match(block, /case when h\.n = 1 then h\.id else b\.LINE_ITEM_ID end/)
      assert.match(block, /'\[\^-\]\+\$'/) // the old read is still the fallback
      assert.match(block, /from \(select distinct lower\(trim\(LINE_ITEM_NAME\)\) as nm from nr_base/)
    })
  }

  it("the six views share one lookup", () => {
    const texts = Object.entries(VIEWS).map(([view, file]) => lookup(createBlock(read(file), view)))
    for (const t of texts) assert.equal(t, texts[0])
    assert.match(texts[0]!, /XANO_LINE_ITEMS_SNAPSHOT where trim\(line_item_id\) <> ''/)
    assert.match(texts[0]!, /where t\.value <> ''/)
  })

  it("the migration only replaces views and grants; checks are commented out", () => {
    const live = read(MIGRATION)
      .split("\n")
      .filter((l) => l.trim() && !l.trim().startsWith("--"))
      .join("\n")
    assert.doesNotMatch(live, /\b(DELETE|UPDATE|INSERT|MERGE|DROP|TRUNCATE|ALTER)\b/i)
    assert.equal((live.match(/create or replace view/gi) ?? []).length, 6)
  })
})
