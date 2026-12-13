/** Which admin home to show during the rollout: the new one or the classic one. */
export type HomeVersion = "new" | "classic"

/** Remembered on the device (local storage) under this key. */
export const HOME_VERSION_KEY = "home.version"

/** `new` or `classic` from a link or storage; anything else is null. */
export function homeVersionFrom(value: string | string[] | null | undefined): HomeVersion | null {
  const v = Array.isArray(value) ? value[0] : value
  return v === "new" || v === "classic" ? v : null
}
