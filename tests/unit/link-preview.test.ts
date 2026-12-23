import { describe, expect, it } from "vitest";
import { checkUrl, decode, fetchPreview, isBlockedIp, parsePreview } from "@/lib/server/link-preview";

describe("isBlockedIp", () => {
  it("blocks private, loopback, link-local, cloud metadata and reserved IPv4", () => {
    for (const ip of ["127.0.0.1", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1", "255.255.255.255", "198.18.0.1"]) expect(isBlockedIp(ip), ip).toBe(true);
  });
  it("allows ordinary public IPv4", () => { for (const ip of ["8.8.8.8", "1.1.1.1", "172.15.0.1", "172.32.0.1", "93.184.216.34", "100.63.0.1"]) expect(isBlockedIp(ip), ip).toBe(false); });
  it("blocks private IPv6 and IPv4 hidden inside IPv6", () => {
    for (const ip of ["::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:7f00:1", "[::1]", "2001:db8::1", "64:ff9b::192.168.0.1"]) expect(isBlockedIp(ip), ip).toBe(true);
    expect(isBlockedIp("2606:4700:4700::1111")).toBe(false);
    expect(isBlockedIp("::ffff:8.8.8.8")).toBe(false);
  });
  it("blocks anything that is not an address", () => { expect(isBlockedIp("example.com")).toBe(true); expect(isBlockedIp("")).toBe(true); });
});

describe("checkUrl", () => {
  it("accepts ordinary public web addresses", () => { expect(checkUrl("https://example.com/a?b=1").ok).toBe(true); expect(checkUrl("http://example.com:8080/").ok).toBe(true); });
  it("refuses other schemes, passwords, odd ports and internal names", () => {
    for (const u of ["file:///etc/passwd", "ftp://example.com", "javascript:alert(1)", "https://user:pw@example.com", "https://example.com:22/", "https://example.com:6379/", "http://localhost/", "http://foo.localhost/", "http://printer.local/", "http://db.internal/", "http://127.0.0.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data", "http://2130706433/", "not a url"]) expect(checkUrl(u).ok, u).toBe(false);
  });
});

describe("fetchPreview", () => {
  it("never connects to a blocked address", async () => {
    for (const u of ["http://127.0.0.1:8080/", "http://169.254.169.254/", "http://[::1]/", "http://localhost/"]) { const r = await fetchPreview(u); expect(r.ok, u).toBe(false); }
  });
});

describe("parsePreview", () => {
  const html = `<html><head><title>Fallback title</title><meta property="og:title" content="Walnut &amp; Oak &#8211; Bench plans"><meta name="description" content="  A bench\n made of wood  "><meta property="og:description" content="Open graph text"><meta property="og:image" content="/img/cover.jpg"><meta property="og:site_name" content="Woodworks"></head><body>x</body></html>`;
  it("prefers open graph tags and resolves a relative picture address", () => {
    expect(parsePreview(html, "https://example.com/plans/bench")).toEqual({ title: "Walnut & Oak – Bench plans", description: "Open graph text", image: "https://example.com/img/cover.jpg", site: "Woodworks" });
  });
  it("falls back to the title and description tags", () => { expect(parsePreview("<title> Just a page </title><meta name='description' content='Plain'>", "https://a.com/")).toEqual({ title: "Just a page", description: "Plain", image: null, site: null }); });
  it("drops pictures that are not web addresses and copes with empty pages", () => {
    expect(parsePreview(`<meta property="og:image" content="javascript:alert(1)">`, "https://a.com/").image).toBeNull();
    expect(parsePreview(`<meta property="og:image" content="data:image/png;base64,AAAA">`, "https://a.com/").image).toBeNull();
    expect(parsePreview("", "https://a.com/")).toEqual({ title: null, description: null, image: null, site: null });
  });
  it("accepts single quotes and attributes in either order", () => { expect(parsePreview(`<meta content='Hi there' property='og:title'>`, "https://a.com/").title).toBe("Hi there"); });
  it("decodes entities safely", () => { expect(decode("a &lt;b&gt; &quot;c&quot; &#x41;&#66; &bogus;")).toBe('a <b> "c" AB &bogus;'); });
});
