import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { LookingAt } from "../LookingAt"
import { campaignsOf } from "../ClientStrip"
import { statusPickerLabel } from "../TasksFilterBar"
import type { CodexTask } from "@/lib/codex/types"

const clients = [{ id: 7, label: "Krusty Krab" }]

describe("LookingAt", () => {
  it("shows Me and A client, and the client picker only for a client", () => {
    const me = renderToStaticMarkup(<LookingAt value="me" clientId="" clients={clients} onMe={() => {}} onClient={() => {}} />)
    expect(me).toContain("Looking at")
    expect(me).toContain("A client")
    expect(me).not.toContain("Agency")
    expect(me).not.toContain("Pick a client")
    const client = renderToStaticMarkup(<LookingAt value="client" clientId="7" clients={clients} onMe={() => {}} onClient={() => {}} />)
    expect(client).toContain("Krusty Krab")
  })
})

describe("status picker label", () => {
  it("names the choice", () => {
    expect(statusPickerLabel(["backlog", "todo", "in_progress", "waiting"])).toBe("Open tasks")
    expect(statusPickerLabel(["done"])).toBe("Done")
    expect(statusPickerLabel([])).toBe("Everything")
    expect(statusPickerLabel(["todo", "waiting"])).toBe("To do, Waiting")
  })
})

describe("campaignsOf", () => {
  it("counts campaigns, most tasks first", () => {
    const t = (mba: string | null) => ({ mba_number: mba }) as unknown as CodexTask
    expect(campaignsOf([t("B"), t("A"), t("A"), t(null)])).toEqual([
      { mba: "A", count: 2 },
      { mba: "B", count: 1 },
    ])
  })
})
