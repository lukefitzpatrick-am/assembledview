import assert from "node:assert/strict"
import test from "node:test"

import { cleanFolderList } from "../folderTemplate"

test("cleanFolderList trims, drops blank lines and refuses names SharePoint can't hold", () => {
  assert.deepEqual(cleanFolderList([" 01. Brief ", "", "02. Planning & KPIs"]), { folders: ["01. Brief", "02. Planning & KPIs"] })
  assert.ok("error" in cleanFolderList(["Bad: name"]))
  assert.ok("error" in cleanFolderList(["a", "A"]))
  assert.ok("error" in cleanFolderList([]))
  assert.ok("error" in cleanFolderList("not a list"))
  assert.ok("error" in cleanFolderList(Array.from({ length: 41 }, (_, i) => `f${i}`)))
})
