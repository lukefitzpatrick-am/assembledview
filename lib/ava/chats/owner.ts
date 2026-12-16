/** The owner key of a saved chat: the Auth0 sub, else the email (as the chat route's taint subject). */
export function chatOwner(user: { sub?: unknown; email?: unknown } | null | undefined): string {
  if (typeof user?.sub === "string" && user.sub) return user.sub
  return typeof user?.email === "string" ? user.email : ""
}
