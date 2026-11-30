/**
 * C-164 (B5a): on the create page a refused save keeps the page dirty and on
 * create. The version save returns "failed" for every refusal it handles
 * itself, and handleSaveAll stops before any success step. The master is
 * already saved (mediaPlanIdRef), so the next Save reuses it.
 *
 * The page is a 9,000-line client component with no render harness, so these
 * pins read its syntax tree (not regexes over the text).
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import ts from "typescript"

const FILE = join(process.cwd(), "app/mediaplans/create/page.tsx")
const src = readFileSync(FILE, "utf8")
const sf = ts.createSourceFile(FILE, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

function findConstFn(name: string): ts.ArrowFunction {
  let found: ts.ArrowFunction | undefined
  const visit = (n: ts.Node) => {
    if (!found && ts.isVariableDeclaration(n) && n.name.getText(sf) === name && n.initializer && ts.isArrowFunction(n.initializer)) {
      found = n.initializer
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  assert.ok(found, `missing const ${name}`)
  return found
}

/** Return statements that belong to `fn` itself (not to callbacks inside it). */
function ownReturns(fn: ts.FunctionLikeDeclaration): ts.ReturnStatement[] {
  const out: ts.ReturnStatement[] = []
  const walk = (n: ts.Node) => {
    if (n !== fn && ts.isFunctionLike(n)) return
    if (ts.isReturnStatement(n)) out.push(n)
    ts.forEachChild(n, walk)
  }
  walk(fn)
  return out
}

/** The nearest enclosing `if` (inside `fn`) of a node, or null. */
function nearestIf(n: ts.Node, fn: ts.Node): ts.IfStatement | null {
  let p: ts.Node | undefined = n.parent
  while (p && p !== fn) {
    if (ts.isIfStatement(p)) return p
    p = p.parent
  }
  return null
}

const versionSave = findConstFn("handleSaveMediaPlanVersion")
const saveAll = findConstFn("handleSaveAll")
const saveMaster = findConstFn("handleSaveMediaPlan")

test("C-164: the version save is typed ok | failed and every own return says which", () => {
  assert.equal(versionSave.type?.getText(sf).replace(/\s+/g, ""), 'Promise<"ok"|"failed">')
  const returns = ownReturns(versionSave)
  const values = returns.map((r) => r.expression?.getText(sf))
  assert.ok(values.every((v) => v === '"ok"' || v === '"failed"'), `bare or other return: ${values.join(", ")}`)
  assert.equal(values.filter((v) => v === '"ok"').length, 1, "one success return")
})

test("C-164: each refusal the version save handles returns failed (and never clears or navigates)", () => {
  const failed = ownReturns(versionSave).filter((r) => r.expression?.getText(sf) === '"failed"')
  // Matched on the condition of the nearest enclosing `if` (B6 notes F2: a
  // wider match let any "failed" satisfy every kind).
  const kinds: Array<[string, (cond: string) => boolean]> = [
    // S3 A3 (C-318): BOSS006 and the publisher guard and S1 pre-flights live in
    // buildCreateVersionLines (pinned below); a refusal there is a null here.
    ["line refusals (buildCreateVersionLines)", (c) => c.trim() === "!prepared"],
    // S3 batch 6: every server refusal (stale base, missing buy type or burst
    // dates, publisher not in Publishers, publish validation, the rest) is
    // handled by handlePlanSaveRefusal and returns here; its kinds are
    // behaviour tests in app/mediaplans/_form/__tests__/savePlanResponse.test.ts.
    ["any server refusal", (c) => c.replace(/\s+/g, "") === "!saveResult.ok"],
  ]
  const seen = new Map<string, number>()
  for (const r of failed) {
    const cond = nearestIf(r, versionSave)?.expression.getText(sf) ?? ""
    const matches = kinds.filter(([, test]) => test(cond)).map(([kind]) => kind)
    assert.equal(matches.length, 1, `a "failed" return must sit in exactly one refusal branch (condition: ${cond || "none"})`)
    seen.set(matches[0]!, (seen.get(matches[0]!) ?? 0) + 1)
    const branch = nearestIf(r, versionSave)!.thenStatement.getText(sf)
    assert.doesNotMatch(branch, /clearDirtyOnSaveSuccess\(\)|router\.push|form\.reset/, `${matches[0]}: no success step`)
  }
  for (const [kind] of kinds) assert.equal(seen.get(kind), 1, `${kind}: exactly one "failed" return`)
  // The "ok" return is the last statement of the try, not inside a branch.
  const ok = ownReturns(versionSave).find((r) => r.expression?.getText(sf) === '"ok"')!
  assert.equal(nearestIf(ok, versionSave), null, '"ok" is not inside a branch')
  // The missing buy type / burst date highlights are set on failure and only
  // cleared when the next save starts, so they stay visible on the page.
  const body = versionSave.getText(sf)
  const refusal = body.slice(body.indexOf("showCreateSaveRefusal(saveResult)"))
  assert.match(findConstFn("showCreateSaveRefusal").getText(sf), /setMissingBuyTypeLineIds,[\s\S]{0,80}setMissingBurstDateLineIds,/)
  assert.match(refusal, /if \(refusal === "session_expired"\) throw new WriteSessionExpiredError\(\)\n\s+return "failed"/)
  assert.equal((src.match(/setMissingBuyTypeLineIds\(\[\]\)/g) ?? []).length, 1, "cleared only at save start")
})

test("C-318: each line refusal in buildCreateVersionLines stops with null, and Save runs them before the first master write", () => {
  const builder = findConstFn("buildCreateVersionLines")
  const kinds: Array<[string, (cond: string) => boolean]> = [
    ["publish with 0 line items (BOSS006)", (c) => /lineItemsForSave\.length === 0/.test(c)],
    ["publisher guard pre-flight", (c) => /^publisherPreflight\.reject$/.test(c.trim())],
    ["publish validation pre-flight", (c) => /^publishPreflight\.stop$/.test(c.trim())],
  ]
  const nulls = ownReturns(builder).filter((r) => r.expression?.getText(sf) === "null")
  assert.equal(nulls.length, kinds.length)
  for (const r of nulls) {
    const cond = nearestIf(r, builder)?.expression.getText(sf) ?? ""
    assert.equal(kinds.filter(([, t]) => t(cond)).length, 1, `null return outside a refusal branch (condition: ${cond || "none"})`)
  }
  const body = saveAll.getText(sf)
  const check = body.indexOf("buildCreateVersionLines(")
  assert.ok(check > 0 && check < body.indexOf("await handleSaveMediaPlan()"), "refusals before the master write")
  // The server's refusals too: a dry run of the same body, before the master.
  const dryRun = body.indexOf("validateOnly: true")
  assert.ok(dryRun > check && dryRun < body.indexOf("await handleSaveMediaPlan()"), "server dry run before the master write")
  assert.match(body, /createSaveRequestBody\(0, fv, mbaNum, clientName, prepared\)/)
  assert.match(body.slice(dryRun), /^validateOnly: true,\s*\}\)\s*if \(!check\.ok\) \{\s*showCreateSaveRefusal\(check\)\s*return\s*\}/)
})

test("C-164: handleSaveAll stops on a failed version save before every success step", () => {
  const body = saveAll.getText(sf)
  const call = body.indexOf("const versionResult = await handleSaveMediaPlanVersion(")
  const stop = body.indexOf('if (versionResult !== "ok") return', call)
  assert.ok(call >= 0 && stop > call, "the result is checked right after the version save")
  for (const step of [
    "clearDirtyOnSaveSuccess()",
    "form.reset(",
    "runSaveSuccessSideEffects(",
    "describePublishSuccessToast(",
    "zipPublishedCreateDocuments(",
    "router.push(",
  ]) {
    const at = body.indexOf(step, call)
    assert.ok(at > stop, `${step} runs only after the ok check`)
  }
  // Exactly one version save call, so every Save path (Save, publish, Save and
  // download all, exitAfter, the AA warning re-run) goes through this check.
  assert.equal((src.match(/handleSaveMediaPlanVersion\(/g) ?? []).length, 1)
})

test("C-164: after a failed save the next Save reuses the saved master (no second create)", () => {
  const body = saveMaster.getText(sf)
  const reuse = body.indexOf("const existingId = mediaPlanIdRef.current")
  const early = body.indexOf("return existingId", reuse)
  const post = body.search(/fetch\(|createMediaPlan\(/)
  assert.ok(reuse >= 0 && early > reuse, "existingId short-circuit")
  assert.ok(post > early, "the master create runs only when no master is held")
  assert.match(body, /mediaPlanIdRef\.current = mediaPlan\.id/)
  // A failed version save does not reset the held master id.
  assert.doesNotMatch(saveAll.getText(sf) + versionSave.getText(sf), /mediaPlanIdRef\.current = null/)
})
