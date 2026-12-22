import assert from "node:assert/strict"
import { test } from "node:test"

import { getClientDisplayName } from "@/lib/clients/slug"
import { clientProjectName } from "@/lib/myhours/sync"

test("getClientDisplayName reads a Drizzle row (mpClientName), not only the snake_case shape (C-830)", () => {
  assert.equal(getClientDisplayName({ id: 25, mpClientName: "Penfolds" }), "Penfolds")
  assert.equal(getClientDisplayName({ mp_client_name: "Penfolds", mpClientName: "Other" }), "Penfolds")
  // The My Hours sync named projects "Client 25" when the name came back empty.
  assert.equal(clientProjectName(25, getClientDisplayName({ id: 25, mpClientName: "Penfolds" })), "Penfolds")
})
