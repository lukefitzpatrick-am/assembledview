import assert from "node:assert/strict"
import test from "node:test"

import { resolveSvgCssColours } from "../svgExportColour"

type Fake = {
  attrs: Map<string, string>
  computed: Map<string, string>
  children: Fake[]
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  querySelectorAll(selector: string): Fake[]
}

function node(attrs: Record<string, string>, children: Fake[] = [], computed: Record<string, string> = {}): Fake {
  return {
    attrs: new Map(Object.entries(attrs)),
    computed: new Map(Object.entries(computed)),
    children,
    getAttribute(name) {
      return this.attrs.get(name) ?? null
    },
    setAttribute(name, value) {
      this.attrs.set(name, value)
    },
    querySelectorAll() {
      return this.children.flatMap((child) => [child, ...child.querySelectorAll("*")])
    },
  }
}

const read = (live: unknown, property: string) => (live as Fake).computed.get(property) ?? ""

test("C-46: export paints take the live node's computed colour, not var()", () => {
  const attrs = { stroke: "var(--av-ink)", fill: "hsl(var(--primary))", style: "stop-color: var(--av-chart-3); opacity: 0.5" }
  const live = node({ stroke: "var(--border)" }, [
    node(attrs, [], { stroke: "rgb(15, 29, 19)", fill: "rgb(36, 102, 70)", "stop-color": "rgb(181, 211, 55)" }),
  ], { stroke: "rgb(222, 215, 200)" })
  const line = node(attrs)
  const clone = node({ stroke: "var(--border)", fill: "var(--unset)" }, [line])
  resolveSvgCssColours(clone, live, read)
  assert.equal(clone.attrs.get("stroke"), "rgb(222, 215, 200)")
  assert.equal(clone.attrs.get("fill"), "var(--unset)", "no computed value: left as it was")
  assert.equal(line.attrs.get("stroke"), "rgb(15, 29, 19)")
  assert.equal(line.attrs.get("fill"), "rgb(36, 102, 70)")
  assert.equal(line.attrs.get("style"), "stop-color: rgb(181, 211, 55); opacity: 0.5")
  assert.equal(live.children[0]!.attrs.get("stroke"), "var(--av-ink)", "the live chart is untouched")
})
