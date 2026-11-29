/**
 * Codex phase 2: encryption at rest for Microsoft 365 refresh tokens
 * (codex_m365_connections). AES-256-GCM; the key is derived with
 * HKDF-SHA256 from APP_SIGNING_SECRET (SigningPurpose "m365-token"), salt
 * "assembledview/m365-token", info "assembledview/m365-token/v<version>".
 * Rotating APP_SIGNING_SECRET or bumping M365_TOKEN_KEY_VERSION makes older
 * rows undecryptable: their owners connect again (decision 3, approved).
 * Nothing here logs a token or a key.
 */
import { appSigningSecret } from "@/lib/security/signingSecret"

export const M365_TOKEN_KEY_VERSION = 1

type Env = Record<string, string | undefined>

export type SealedToken = { ciphertext: string; iv: string; keyVersion: number }

function toB64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url")
}

function fromB64Url(text: string): Uint8Array<ArrayBuffer> {
  const bytes = Buffer.from(text, "base64url")
  const out = new Uint8Array(new ArrayBuffer(bytes.length))
  out.set(bytes)
  return out
}

async function tokenKey(version: number, env: Env): Promise<CryptoKey> {
  const master = appSigningSecret(env)
  if (!master) throw new Error("APP_SIGNING_SECRET is not set; Microsoft 365 tokens can't be stored")
  const enc = new TextEncoder()
  const ikm = await crypto.subtle.importKey("raw", enc.encode(master), "HKDF", false, ["deriveKey"])
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: enc.encode("assembledview/m365-token"),
      info: enc.encode(`assembledview/m365-token/v${version}`),
    },
    ikm,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  )
}

/** Encrypts with the current key version. The owner email is bound as additional data. */
export async function sealToken(plaintext: string, ownerEmail: string, env: Env = process.env as Env): Promise<SealedToken> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await tokenKey(M365_TOKEN_KEY_VERSION, env)
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(ownerEmail) },
    key,
    new TextEncoder().encode(plaintext),
  )
  return { ciphertext: toB64Url(new Uint8Array(ct)), iv: toB64Url(iv), keyVersion: M365_TOKEN_KEY_VERSION }
}

/**
 * The plaintext, or null when it can't be opened: another key version, a
 * rotated secret, a row moved to another owner, or tampering. Callers treat
 * null as "connect again".
 */
export async function openToken(sealed: SealedToken, ownerEmail: string, env: Env = process.env as Env): Promise<string | null> {
  if (sealed.keyVersion !== M365_TOKEN_KEY_VERSION) return null
  try {
    const key = await tokenKey(sealed.keyVersion, env)
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64Url(sealed.iv), additionalData: new TextEncoder().encode(ownerEmail) },
      key,
      fromB64Url(sealed.ciphertext),
    )
    return new TextDecoder().decode(pt)
  } catch {
    return null
  }
}
