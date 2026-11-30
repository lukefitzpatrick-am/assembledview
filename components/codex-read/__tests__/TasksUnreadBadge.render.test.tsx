/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

const features = vi.hoisted(() => ({ on: {} as Record<string, boolean> }))
vi.mock("@/lib/features/client", () => ({ clientFeatureOn: (key: string) => features.on[key] === true }))

import { TasksUnreadBadge, unreadBadgeText } from "../TasksUnreadBadge"

describe("TasksUnreadBadge", () => {
  it("shows nothing at zero and caps at 99+", () => {
    expect(unreadBadgeText(0)).toBeNull()
    expect(unreadBadgeText(-1)).toBeNull()
    expect(unreadBadgeText(Number.NaN)).toBeNull()
    expect(unreadBadgeText(4)).toBe("4")
    expect(unreadBadgeText(140)).toBe("99+")
  })

  it("renders nothing with codex_notifications off, or before the count loads", () => {
    expect(renderToStaticMarkup(<TasksUnreadBadge />)).toBe("")
    features.on = { codex_notifications: true }
    expect(renderToStaticMarkup(<TasksUnreadBadge />)).toBe("")
  })
})
