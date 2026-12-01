/** Site Watch only reaches public addresses (security review L7): every redirect hop and every DNS answer is checked. */
import assert from "node:assert/strict"
import test from "node:test"

import { isPrivateIp, isPublicUrl, makeFetchUrl, type LookupAll } from "../fetchPage"

const publicDns: LookupAll = async () => [{ address: "93.184.216.34", family: 4 }]

function fakeFetch(routes: Record<string, () => Response>) {
  const asked: string[] = []
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    asked.push(url)
    assert.equal(init?.redirect, "manual", "redirects are followed by hand")
    const r = routes[url]
    if (!r) throw new Error(`unexpected fetch ${url}`)
    return r()
  }) as typeof fetch
  return { f, asked }
}

const redirect = (to: string) => () => new Response(null, { status: 302, headers: { location: to } })
const page = (body: string) => () => new Response(body, { status: 200, headers: { "content-type": "text/html" } })

test("host text forms of private addresses are refused", () => {
  for (const u of [
    "http://localhost./",
    "http://foo.localhost./",
    "http://100.64.0.1/",
    "http://100.127.255.254/",
    "http://198.18.0.1/",
    "http://224.0.0.1/",
    "http://255.255.255.255/",
    "http://[fd00::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://2130706433/",
  ]) {
    assert.equal(isPublicUrl(u), false, u)
  }
  assert.equal(isPublicUrl("https://www.jayco.com.au./"), true)
})

test("isPrivateIp covers v4 and v6 private, reserved and mapped answers", () => {
  for (const ip of ["127.0.0.1", "10.0.0.1", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.1.1", "0.0.0.0", "::1", "::", "fe80::1", "fc00::1", "::ffff:10.0.0.1", "64:ff9b::a00:1"]) {
    assert.equal(isPrivateIp(ip), true, ip)
  }
  for (const ip of ["8.8.8.8", "93.184.216.34", "2606:4700::1111", "172.32.0.1", "100.128.0.1"]) {
    assert.equal(isPrivateIp(ip), false, ip)
  }
})

test("a redirect to a private address is refused before it is fetched", async () => {
  const { f, asked } = fakeFetch({ "https://site.test/": redirect("http://169.254.169.254/latest/meta-data") })
  const res = await makeFetchUrl({ fetch: f, lookup: publicDns })("https://site.test/")
  assert.equal(res.ok, false)
  assert.deepEqual(asked, ["https://site.test/"])
})

test("a public name that resolves to a private address is refused", async () => {
  const { f, asked } = fakeFetch({})
  const lookup: LookupAll = async (host) => (host === "evil.test" ? [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.5", family: 4 }] : [])
  const res = await makeFetchUrl({ fetch: f, lookup })("https://evil.test/")
  assert.equal(res.ok, false)
  assert.deepEqual(asked, [])
})

test("a redirect hop whose name resolves privately is refused", async () => {
  const { f, asked } = fakeFetch({ "https://site.test/": redirect("https://inside.test/admin") })
  const lookup: LookupAll = async (host) => [{ address: host === "inside.test" ? "192.168.0.10" : "93.184.216.34", family: 4 }]
  const res = await makeFetchUrl({ fetch: f, lookup })("https://site.test/")
  assert.equal(res.ok, false)
  assert.deepEqual(asked, ["https://site.test/"])
})

test("public redirects are followed, relative locations resolve, and finalUrl is the last hop", async () => {
  const { f, asked } = fakeFetch({
    "http://site.test/": redirect("https://site.test/"),
    "https://site.test/": redirect("/home"),
    "https://site.test/home": page("<html>ok</html>"),
  })
  const res = await makeFetchUrl({ fetch: f, lookup: publicDns })("http://site.test/")
  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.finalUrl, "https://site.test/home")
    assert.equal(res.status, 200)
    assert.equal(res.body, "<html>ok</html>")
  }
  assert.equal(asked.length, 3)
})

test("redirect loops stop after a fixed number of hops", async () => {
  const { f, asked } = fakeFetch({ "https://a.test/": redirect("https://b.test/"), "https://b.test/": redirect("https://a.test/") })
  const res = await makeFetchUrl({ fetch: f, lookup: publicDns })("https://a.test/")
  assert.equal(res.ok, false)
  assert.ok(asked.length <= 6, String(asked.length))
})

test("a name that does not resolve is refused", async () => {
  const { f } = fakeFetch({})
  const lookup: LookupAll = async () => {
    throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" })
  }
  const res = await makeFetchUrl({ fetch: f, lookup })("https://gone.test/")
  assert.deepEqual(res, { ok: false, error: "ENOTFOUND" })
})
