/**
 * App-only Graph token signed with a certificate (client assertion), for the
 * AssembledView Provisioning app. Phase 1 writes (channels, folders, Team
 * members) use only this; a client secret is never enough to write (C-581).
 *
 * The certificate comes as one value: the PEM file holding the private key and
 * the certificate, base64 encoded on one line (M365_PROVISIONING_CERT_PEM_BASE64).
 * The x5t header is the certificate's SHA-1 thumbprint, as Entra expects.
 */
import { createPrivateKey, randomUUID, sign, X509Certificate } from "node:crypto"

import { MS_GRAPH_SCOPE, MS_LOGIN_BASE_URL } from "@/lib/config/endpoints"
import type { GraphTransport } from "@/lib/m365/graphTransport"

export type CertCredentials = { tenantId: string; clientId: string; pemBase64: string }

const b64url = (b: Buffer) => b.toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")

/** Splits the decoded PEM into key and certificate. Throws a plain message when either is missing. */
export function parseCertPem(pemBase64: string): { keyPem: string; certPem: string; x5t: string } {
  const pem = Buffer.from(pemBase64.trim(), "base64").toString("utf8")
  const key = /-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA )?PRIVATE KEY-----/.exec(pem)?.[0]
  const cert = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(pem)?.[0]
  if (!key || !cert) throw new Error("The certificate setting (M365_PROVISIONING_CERT_PEM_BASE64 or M365_SITE_GRANT_CERT_PEM_BASE64) must hold both the private key and the certificate.")
  const thumb = new X509Certificate(cert).fingerprint.replace(/:/g, "")
  return { keyPem: key, certPem: cert, x5t: b64url(Buffer.from(thumb, "hex")) }
}

/** The signed client assertion (RS256 JWT), valid for 10 minutes. */
export function clientAssertion(c: CertCredentials, nowMs: number): string {
  const { keyPem, x5t } = parseCertPem(c.pemBase64)
  const iat = Math.floor(nowMs / 1000)
  const header = b64url(Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", x5t })))
  const payload = b64url(
    Buffer.from(
      JSON.stringify({
        aud: `${MS_LOGIN_BASE_URL}/${c.tenantId}/oauth2/v2.0/token`,
        iss: c.clientId,
        sub: c.clientId,
        jti: randomUUID(),
        nbf: iat,
        iat,
        exp: iat + 600,
      }),
    ),
  )
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${payload}`), createPrivateKey(keyPem))
  return `${header}.${payload}.${b64url(signature)}`
}

export function createCertGraphToken(input: { credentials: CertCredentials; transport: GraphTransport; now?: () => number }): () => Promise<string> {
  let cache: { token: string; until: number } | null = null
  const now = input.now ?? (() => Date.now())
  return async () => {
    const t = now()
    if (cache && cache.until - 60_000 > t) return cache.token
    const res = await input.transport({
      method: "POST",
      url: `${MS_LOGIN_BASE_URL}/${encodeURIComponent(input.credentials.tenantId)}/oauth2/v2.0/token`,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: input.credentials.clientId,
        scope: MS_GRAPH_SCOPE,
        grant_type: "client_credentials",
        client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        client_assertion: clientAssertion(input.credentials, t),
      }).toString(),
    })
    if (res.status < 200 || res.status >= 300) {
      let detail = ""
      try {
        detail = `: ${(JSON.parse(res.bodyText) as { error_description?: string }).error_description ?? ""}`.slice(0, 300)
      } catch {
        // not JSON
      }
      throw new Error(`Entra refused the certificate for app ${input.credentials.clientId} (${res.status})${detail}`)
    }
    const json = JSON.parse(res.bodyText) as { access_token?: string; expires_in?: number }
    if (!json.access_token) throw new Error("Entra token response missing access_token")
    cache = { token: json.access_token, until: t + (Number(json.expires_in) || 3600) * 1000 }
    return json.access_token
  }
}
