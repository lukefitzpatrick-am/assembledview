import { describe, expect, it } from "vitest"

import { isBlobInFolder } from "@/lib/creative/blobOwnership"
import { planDocumentBlobPathname } from "../planDocumentBlob"

describe("planDocumentBlobPathname", () => {
  it("writes a path the plan file server can read back, whatever the file name", () => {
    for (const name of ["Plan 100%.pdf", "Plan #2.xlsx", "Q?.pdf", "Plan v6.pdf"]) {
      const pathname = planDocumentBlobPathname("glenda008", 6, "mba_pdf", name)
      expect(pathname.startsWith("plans/glenda008/v6/mba_pdf/")).toBe(true)
      expect(isBlobInFolder({ blob_pathname: pathname, blob_url: pathname }, "plans/glenda008/"), name).toBe(true)
    }
  })
})
