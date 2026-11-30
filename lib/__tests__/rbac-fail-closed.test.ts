import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { User } from "@auth0/nextjs-auth0/types"

import {
  canAccessPage,
  getUserClientSlugs,
  getUserMbaNumbers,
  getHighestRole,
  getUserRoles,
  hasRole,
  userHasAdminAccess,
} from "@/lib/rbac"

const ROLE_CLAIM = "https://assembledview.com/roles"

function sessionUser(roles: string[]): User {
  return { [ROLE_CLAIM]: roles } as unknown as User
}

describe("rbac fail-closed unknown / removed roles", () => {
  it('roles ["manager"] are denied admin access and do not throw', () => {
    const user = sessionUser(["manager"])
    assert.doesNotThrow(() => getUserRoles(user))
    assert.deepEqual(getUserRoles(user), [])
    assert.equal(userHasAdminAccess(user), false)
    assert.equal(hasRole(user, "admin"), false)
    assert.equal(canAccessPage(user, "management"), false)
    assert.equal(canAccessPage(user, "finance"), false)
    assert.equal(canAccessPage(user, "mediaplans"), false)
    assert.equal(getHighestRole(user), null)
  })

  it('roles ["nonsense"] are denied admin access and do not throw', () => {
    const user = sessionUser(["nonsense"])
    assert.doesNotThrow(() => getUserRoles(user))
    assert.deepEqual(getUserRoles(user), [])
    assert.equal(userHasAdminAccess(user), false)
    assert.equal(hasRole(user, "admin"), false)
    assert.equal(canAccessPage(user, "management"), false)
    assert.equal(getHighestRole(user), null)
  })

  it("admin and client sessions keep their roles", () => {
    assert.deepEqual(getUserRoles(sessionUser(["admin"])), ["admin"])
    assert.equal(userHasAdminAccess(sessionUser(["admin"])), true)
    assert.deepEqual(getUserRoles(sessionUser(["client"])), ["client"])
    assert.equal(userHasAdminAccess(sessionUser(["client"])), false)
  })

  it("user_metadata never grants a role or a client slug (users can edit it themselves)", () => {
    const user = { sub: "auth0|u", email: "u@x.test", user_metadata: { role: "admin", roles: ["admin"], client_slug: "acme" } } as unknown as User
    assert.deepEqual(getUserRoles(user), [])
    assert.equal(userHasAdminAccess(user), false)
    assert.deepEqual(getUserClientSlugs(user), [])
  })

  it("reads a client's MBA list from the token claim the login Action sends (C-457)", () => {
    const user = {
      sub: "auth0|c",
      "https://assembledview.com/roles": ["client"],
      "https://assembledview.com/mba_numbers": ["acme001", " ", "ACME002"],
    } as unknown as User
    assert.deepEqual(getUserMbaNumbers(user), ["acme001", "ACME002"])
    const both = { ...user, app_metadata: { mba_numbers: ["acme001", "acme003"] } } as unknown as User
    assert.deepEqual(getUserMbaNumbers(both), ["acme001", "ACME002", "acme003"])
    assert.deepEqual(getUserMbaNumbers({ sub: "x", user_metadata: { mba_numbers: ["evil001"] } } as unknown as User), [])
  })
  it("infers admin only from the exact user-admin permissions (C-458)", () => {
    const withPerms = (permissions: string[]) => ({ sub: "auth0|p", permissions }) as unknown as User
    assert.deepEqual(getUserRoles(withPerms(["write:users"])), ["admin"])
    assert.deepEqual(getUserRoles(withPerms(["delete:users"])), ["admin"])
    assert.deepEqual(getUserRoles(withPerms(["write:users_profile", "delete:users_sessions", "read:users"])), [])
  })
})
