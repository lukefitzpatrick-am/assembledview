/**
 * B57: a failed client save tells the user in the shared dialog (it was the
 * browser's alert()). The save stays in progress until the message is read,
 * as before: Save comes back only after OK. Q858-869: the dialog shows the
 * server's plain words and reference once, and a field problem goes under
 * its field instead.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { setClientFeatureSnapshot } from "@/lib/features/client"

const toastMock = vi.hoisted(() => vi.fn())

vi.mock("@/contexts/AuthContext", () => ({
  useAuthContext: () => ({ isAdmin: true }),
}))
vi.mock("@/components/ui/use-toast", () => ({
  useToast: () => ({ toast: toastMock }),
}))
vi.mock("@/components/clients/PlatformAccountsSection", () => ({
  PlatformAccountsSection: () => null,
}))
vi.mock("@/components/clients/ConversionSettingsSection", () => ({
  ConversionSettingsSection: () => null,
}))

import { EditClientForm } from "@/components/EditClientForm"

const CLIENT = {
  id: 58,
  mp_client_name: "Humanforce",
  mbaidentifier: "HUMFOR",
  clientcategory: "Software",
  payment_days: 30,
  monthlyretainer: 1000,
}

let container: HTMLDivElement
let root: Root
const onSuccess = vi.fn()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  setClientFeatureSnapshot({ channel_client_fees: true })
  toastMock.mockReset()
  onSuccess.mockReset()
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        { error: "Something unexpected stopped this. Nothing was saved. Try again.", code: "unexpected", ref: "7F3KQ2" },
        { status: 500 },
      ),
    ),
  )
  vi.spyOn(console, "error").mockImplementation(() => {})
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  setClientFeatureSnapshot(null)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function settle() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function button(text: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll("button")].find((el) => el.textContent?.trim() === text)
  expect(found, text).toBeTruthy()
  return found as HTMLButtonElement
}

describe("EditClientForm save error (B57)", () => {
  it("shows the failure in the shared dialog and holds the save until OK", async () => {
    act(() => root.render(<EditClientForm client={CLIENT as never} onSuccess={onSuccess} />))
    act(() => button("Save Changes").click())
    await settle()

    const dialog = document.querySelector('[role="alertdialog"]')
    expect(dialog?.textContent).toContain("Couldn't save Humanforce")
    expect(dialog?.textContent).toContain("Something unexpected stopped this. Nothing was saved. Try again. Ref 7F3KQ2")
    expect(dialog?.textContent).not.toContain("Failed to")
    expect(toastMock).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(button("Saving…").disabled).toBe(true)

    act(() => button("OK").click())
    await settle()
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    expect(button("Save Changes").disabled).toBe(false)
  })

  it("a refusal on a field shows under that field, with no dialog", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          {
            error: "Key contact phone isn't in a form the app can store. Nothing was saved.",
            code: "invalid_value",
            ref: "7F3KQ2",
            fieldErrors: { keyphone: "This isn't in a form the app can store. Use digits only." },
          },
          { status: 400 },
        ),
      ),
    )
    act(() => root.render(<EditClientForm client={CLIENT as never} onSuccess={onSuccess} />))
    act(() => button("Save Changes").click())
    await settle()

    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    expect(document.body.textContent).toContain("This isn't in a form the app can store. Use digits only.")
    expect(onSuccess).not.toHaveBeenCalled()
  })
})
