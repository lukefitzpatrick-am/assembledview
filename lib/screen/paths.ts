/**
 * Wall screen paths that pass middleware with no session (wall screen D6):
 * the screen page `/screen/<token>` and its feed `/api/screen/<token>/feed`.
 * The signed device link in the path is the authorisation, checked by the
 * page and the feed route themselves (resolveScreenLink). Edge safe.
 */
export function isScreenLinkPath(pathname: string): boolean {
  return /^\/screen\/[^/]+$/.test(pathname) || /^\/api\/screen\/[^/]+\/feed$/.test(pathname)
}
