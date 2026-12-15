/**
 * B48 (S16 A): `isFeatureOn` and the browser snapshot resolve `requires`
 * transitively, so no getter or browser check repeats them. The table below
 * is the rule each deleted getter coded by hand before B48: for every switch
 * and every on/off combination of it and its requirements, the one function
 * gives the same answer, so nothing changes for any combination.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { effectiveFeatureOn, FEATURE_DEFINITIONS, featureDefinition, type FeatureRow } from "@/lib/features/registry"
import { isFeatureOn, readClientFeatureSnapshot, setFeatureRowReaderForTests } from "@/lib/features/server"
import { clientFeatureOn, setClientFeatureSnapshot } from "@/lib/features/client"

type On = Record<string, boolean>

/** The getters before B48 (lib/codex/flag.ts, trueUp/flag.ts, deliveryFlags combine*, fromDate combine, the folds). */
const BEFORE: Record<string, (on: On) => boolean> = {
  codex_routines: (r) => r.codex_notifications && r.codex_routines,
  // S5c: the alias tick rides on the unmatched delivery queue.
  client_alias_on_relabel: (r) => r.unmatched_delivery_queue && r.client_alias_on_relabel,
}

function closure(key: string, out = new Set<string>()): Set<string> {
  out.add(key)
  for (const k of featureDefinition(key)?.requires ?? []) closure(k, out)
  return out
}

function combinations(keys: string[]): On[] {
  return Array.from({ length: 2 ** keys.length }, (_, n) => Object.fromEntries(keys.map((k, i) => [k, ((n >> i) & 1) === 1])))
}

const row = (key: string, enabled: boolean): FeatureRow => ({ key, enabled, updatedAt: null, updatedBy: null, updatedByName: null, note: null })

const SWITCHES = FEATURE_DEFINITIONS.filter((d) => d.source === "switch")

test("every switch with requires has its old rule in the table (a new requires is a reviewed decision)", () => {
  const withRequires = FEATURE_DEFINITIONS.filter((d) => "requires" in d && d.requires?.length).map((d) => d.key)
  assert.deepEqual([...withRequires].sort(), Object.keys(BEFORE).sort())
})

test("requires has no loop and names only registry switches", () => {
  for (const def of FEATURE_DEFINITIONS) {
    const walk = (key: string, path: string[]) => {
      assert.ok(featureDefinition(key), `${def.key} requires unknown ${key}`)
      assert.ok(!path.includes(key), `loop: ${[...path, key].join(" > ")}`)
      for (const k of featureDefinition(key)?.requires ?? []) walk(k, [...path, key])
    }
    walk(def.key, [])
  }
})

for (const def of SWITCHES) {
  test(`${def.key}: isFeatureOn and the browser snapshot match the old rule for every combination`, async () => {
    const keys = [...closure(def.key)]
    const before = BEFORE[def.key] ?? ((r: On) => r[def.key])
    try {
      for (const on of combinations(keys)) {
        setFeatureRowReaderForTests(async () => new Map(keys.map((k) => [k, row(k, on[k])])))
        const label = JSON.stringify(on)
        assert.equal(await isFeatureOn(def.key, {}), before(on), label)
        assert.equal(effectiveFeatureOn(def.key, (k) => on[k] === true, () => true), before(on), label)
        if (def.clientVisible) {
          const snapshot = await readClientFeatureSnapshot({})
          assert.equal(snapshot[def.key as keyof typeof snapshot], before(on), `snapshot ${label}`)
          setClientFeatureSnapshot(snapshot)
          assert.equal(clientFeatureOn(def.key as keyof typeof snapshot), before(on), `browser ${label}`)
        }
      }
    } finally {
      setFeatureRowReaderForTests(null)
      setClientFeatureSnapshot(null)
    }
  })
}
