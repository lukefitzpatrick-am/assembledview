import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createPublicKey, verify } from "node:crypto"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import type { GraphTransport, GraphTransportRequest } from "../../graphTransport"
import { clientAssertion, createCertGraphToken, parseCertPem } from "../certToken"

/** A throwaway self-signed certificate made for this run (needs openssl on PATH; skipped without it). */
function makeCert(): { pemBase64: string; certPem: string; sha1: string } | null {
  try {
    const dir = mkdtempSync(join(tmpdir(), "m365cert-"))
    const key = join(dir, "k.pem")
    const cert = join(dir, "c.pem")
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=av-test"], { stdio: "ignore" })
    const certPem = readFileSync(cert, "utf8")
    const fp = execFileSync("openssl", ["x509", "-in", cert, "-noout", "-fingerprint", "-sha1"], { encoding: "utf8" })
    return {
      pemBase64: Buffer.from(readFileSync(key, "utf8") + certPem).toString("base64"),
      certPem,
      sha1: fp.split("=")[1].trim().replace(/:/g, "").toLowerCase(),
    }
  } catch {
    return null
  }
}

const cert = makeCert()
const opts = { skip: cert ? false : "openssl not available" }
const b64urlJson = (s: string) => JSON.parse(Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"))

test("the assertion is an RS256 JWT for this app with the certificate's thumbprint", opts, () => {
  const c = { tenantId: "tenant-1", clientId: "app-1", pemBase64: cert!.pemBase64 }
  const jwt = clientAssertion(c, 1_700_000_000_000)
  const [h, p, s] = jwt.split(".")
  const header = b64urlJson(h)
  const payload = b64urlJson(p)
  assert.equal(header.alg, "RS256")
  assert.equal(Buffer.from(header.x5t.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("hex"), cert!.sha1)
  assert.equal(payload.iss, "app-1")
  assert.equal(payload.sub, "app-1")
  assert.match(payload.aud, /\/tenant-1\/oauth2\/v2\.0\/token$/)
  assert.equal(payload.exp - payload.nbf, 600)
  const sig = Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64")
  assert.ok(verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey(cert!.certPem), sig))
})

test("a PEM without the certificate or without the key is refused plainly", opts, () => {
  const keyOnly = Buffer.from(Buffer.from(cert!.pemBase64, "base64").toString("utf8").split("-----BEGIN CERTIFICATE-----")[0]).toString("base64")
  assert.throws(() => parseCertPem(keyOnly), /both the private key and the certificate/)
  assert.throws(() => parseCertPem(Buffer.from(cert!.certPem).toString("base64")), /both the private key and the certificate/)
})

test("the token request sends the assertion, never a secret, and is cached", opts, async () => {
  const calls: GraphTransportRequest[] = []
  const transport: GraphTransport = async (req) => {
    calls.push(req)
    return { status: 200, headers: {}, bodyText: JSON.stringify({ access_token: "tok", expires_in: 3600 }) }
  }
  const token = createCertGraphToken({ credentials: { tenantId: "t", clientId: "a", pemBase64: cert!.pemBase64 }, transport, now: () => 1_000 })
  assert.equal(await token(), "tok")
  assert.equal(await token(), "tok")
  assert.equal(calls.length, 1)
  const form = new URLSearchParams(calls[0].body ?? "")
  assert.equal(form.get("client_assertion_type"), "urn:ietf:params:oauth:client-assertion-type:jwt-bearer")
  assert.ok(form.get("client_assertion"))
  assert.equal(form.get("client_secret"), null)
})
