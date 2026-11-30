const PAINT_ATTRS = ["fill", "stroke", "color", "stop-color", "flood-color"] as const

type Paintable = {
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  querySelectorAll(selector: string): Iterable<Paintable>
}

/** The live node's computed value of a CSS property (concrete, never var()). */
export type ComputedReader = (live: Paintable, property: string) => string

const readComputed: ComputedReader = (live, property) =>
  getComputedStyle(live as unknown as Element).getPropertyValue(property)

function concrete(value: string): string | null {
  const v = value.trim()
  return v && !v.includes("var(") ? v : null
}

/**
 * C-46: replace `var(--token)` paints on a cloned SVG with the computed value
 * of the same node in the live SVG, so a standalone export carries concrete
 * colours. Covers fill, stroke, color, stop-color and flood-color attributes
 * and inline style declarations. `clone` must be a deep clone of `live`
 * (nodes pair up in document order). A value with no computed value stays.
 */
export function resolveSvgCssColours(
  clone: Paintable,
  live: Paintable,
  read: ComputedReader = readComputed,
): void {
  const cloned = [clone, ...clone.querySelectorAll("*")]
  const lived = [live, ...live.querySelectorAll("*")]
  cloned.forEach((node, i) => {
    const source = lived[i]
    if (!source) return
    for (const attr of PAINT_ATTRS) {
      const raw = node.getAttribute(attr)
      if (!raw || !raw.includes("var(")) continue
      const next = concrete(read(source, attr))
      if (next) node.setAttribute(attr, next)
    }
    const style = node.getAttribute("style")
    if (!style || !style.includes("var(")) return
    const next = style
      .split(";")
      .map((decl) => {
        const at = decl.indexOf(":")
        if (at < 0 || !decl.includes("var(")) return decl
        const value = concrete(read(source, decl.slice(0, at).trim().toLowerCase()))
        return value ? `${decl.slice(0, at + 1)} ${value}` : decl
      })
      .join(";")
    if (next !== style) node.setAttribute("style", next)
  })
}
