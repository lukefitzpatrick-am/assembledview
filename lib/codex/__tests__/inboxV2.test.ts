import assert from "node:assert/strict"
import test from "node:test"

import { fromBell, fromMeetingActions, fromProposals, inboxKeyAction, isTypingTarget, mergeInbox, moveCursor } from "../inboxV2"

test("merges the three sources newest first with unique keys", () => {
  const proposals = fromProposals([
    {
      note_id: 1,
      meeting_title: "Golf weekly",
      proposals: [
        { id: 5, proposed_title: "Send IO", proposed_assignee_email: "b@x.au", proposed_mba_number: "golf025", possible_duplicate: true, created_at: "2026-11-27T00:00:00Z" },
      ],
    },
  ])
  const bell = fromBell([{ id: 5, task_id: 9, task_title: "Brief", text: "Luke assigned you Brief", created_at: "2026-11-28T00:00:00Z", read_at: null }])
  const tasks = fromMeetingActions([{ id: 9, title: "Brief", created_at: "2026-11-01T00:00:00Z", mba_number: null }])
  const merged = mergeInbox(proposals, bell, tasks, bell)
  assert.deepEqual(merged.map((e) => e.key), ["notification:5", "proposal:5", "meeting_action:9"])
  assert.equal(merged[1].detail, "Golf weekly · b@x.au · golf025 · Possible duplicate")
  assert.equal(merged[0].href, "/tasks/9")
  assert.equal(merged[0].unread, true)
  assert.equal(merged[1].href, null)
})

test("keys: j/k move (arrows are left to the page); e done except proposals; a and x only on proposals; modifiers ignored", () => {
  assert.equal(inboxKeyAction("j", null), "next")
  assert.equal(inboxKeyAction("k", "proposal"), "prev")
  assert.equal(inboxKeyAction("e", "notification"), "done")
  assert.equal(inboxKeyAction("e", "meeting_action"), "done")
  assert.equal(inboxKeyAction("e", "proposal"), null)
  assert.equal(inboxKeyAction("a", "proposal"), "accept")
  assert.equal(inboxKeyAction("a", "notification"), null)
  assert.equal(inboxKeyAction("x", "proposal"), "dismiss")
  assert.equal(inboxKeyAction("Enter", "meeting_action"), "open")
  assert.equal(inboxKeyAction("Enter", "proposal"), null)
  assert.equal(inboxKeyAction("e", "notification", { ctrl: true }), null)
  assert.equal(inboxKeyAction("q", "notification"), null)
  assert.equal(inboxKeyAction("ArrowDown", "notification"), null)
})

test("moveCursor stays inside the list", () => {
  assert.equal(moveCursor(-1, 1, 3), 0)
  assert.equal(moveCursor(-1, -1, 3), 2)
  assert.equal(moveCursor(2, 1, 3), 2)
  assert.equal(moveCursor(0, -1, 3), 0)
  assert.equal(moveCursor(1, 0, 0), -1)
})

test("typing in a field, or Enter on a button, link or tab, is never a shortcut", () => {
  assert.equal(isTypingTarget({ tagName: "input" }), true)
  assert.equal(isTypingTarget({ tagName: "TEXTAREA" }), true)
  assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: true }), true)
  assert.equal(isTypingTarget({ tagName: "BUTTON" }), true)
  assert.equal(isTypingTarget({ tagName: "a" }), true)
  assert.equal(isTypingTarget({ tagName: "DIV", getAttribute: (n) => (n === "role" ? "tab" : null) }), true)
  assert.equal(isTypingTarget({ tagName: "LI", getAttribute: () => "option" }), false)
  assert.equal(isTypingTarget({ tagName: "BODY" }), false)
  assert.equal(isTypingTarget(null), false)
})

test("a note or thread notification opens where it points, not a task", () => {
  const [entry] = fromBell([{ id: 6, task_id: 0, task_title: "Brief", text: "Olive mentioned you", created_at: "2026-11-30T00:00:00Z", read_at: null, href: "/tasks?mba=golf025&note=7" }])
  assert.equal(entry?.href, "/tasks?mba=golf025&note=7")
})
