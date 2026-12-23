import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

// Fetches a web page so a link on a board can show its title, picture and description.
// A server that fetches addresses people type in can be tricked into reading the private network, so every address is checked:
// only http and https, ordinary ports, and the IP address the connection really uses must be a public one (checked at connect
// time, so a name that changes its answer cannot slip through). Redirects are followed a few times and each hop is checked again.

export type Preview = { title: string | null; description: string | null; image: string | null; site: string | null };

const v4 = (ip: string): number[] | null => { const p = ip.split("."); return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && Number(x) < 256) ? p.map(Number) : null; };

/** True for any address that is not a normal public internet address. */
export function isBlockedIp(ip: string): boolean {
  const a = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (net.isIPv4(a)) {
    const [p, q] = v4(a)!;
    return p === 0 || p === 10 || p === 127 || (p === 100 && q >= 64 && q <= 127) || (p === 169 && q === 254) || (p === 172 && q >= 16 && q <= 31) ||
      (p === 192 && q === 0) || (p === 192 && q === 168) || (p === 198 && (q === 18 || q === 19 || q === 51)) || (p === 203 && q === 0) || p >= 224;
  }
  if (net.isIPv6(a)) {
    if (a === "::" || a === "::1") return true;
    const mapped = a.match(/^(?:::ffff:|::|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/); // IPv4 hidden inside an IPv6 address
    if (mapped) return isBlockedIp(mapped[1]);
    const hexMapped = a.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMapped) { const hi = parseInt(hexMapped[1], 16), lo = parseInt(hexMapped[2], 16); return isBlockedIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`); }
    const first = parseInt(a.split(":")[0] || "0", 16);
    return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00 || a.startsWith("2001:db8") || a.startsWith("2001:0db8");
  }
  return true; // not an address at all
}

const ALLOWED_PORTS = new Set(["", "80", "443", "8080", "8443"]);
export function checkUrl(raw: string): { ok: true; url: URL } | { ok: false; error: string } {
  let u: URL;
  try { u = new URL(raw); } catch { return { ok: false, error: "That is not a web address." }; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, error: "Only http and https links can be previewed." };
  if (u.username || u.password) return { ok: false, error: "Links with a password in them are not allowed." };
  if (!ALLOWED_PORTS.has(u.port)) return { ok: false, error: "That port is not allowed." };
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || (net.isIP(host) && isBlockedIp(host))) return { ok: false, error: "That address is not on the public internet." };
  return { ok: true, url: u };
}

// The check that matters: the address the connection is really made to.
function safeLookup(hostname: string, options: dns.LookupOptions, cb: (err: NodeJS.ErrnoException | null, address?: string | dns.LookupAddress[], family?: number) => void) {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err);
    const list = addrs as dns.LookupAddress[];
    if (!list.length || list.some((x) => isBlockedIp(x.address))) { const e: NodeJS.ErrnoException = new Error("That address is not on the public internet."); e.code = "EBLOCKED"; return cb(e); }
    if (options.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

type Got = { status: number; headers: http.IncomingHttpHeaders; body: string; finalUrl: URL };
function once(u: URL, accept: string, maxBytes: number): Promise<Got> {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(u, { method: "GET", lookup: safeLookup as never, timeout: 6000, headers: { "user-agent": "Mozilla/5.0 (compatible; BuildLabLinkPreview/1.0)", accept, "accept-language": "en" } }, (res) => {
      const chunks: Buffer[] = []; let n = 0;
      res.on("data", (c: Buffer) => { n += c.length; chunks.push(c); if (n > maxBytes) { res.destroy(); } });
      const done = () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8"), finalUrl: u });
      res.on("end", done); res.on("close", done); res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("The site took too long to answer.")));
    req.on("error", reject);
    req.end();
  });
}

export async function safeGet(raw: string, accept: string, maxBytes = 512 * 1024): Promise<Got> {
  let url = raw;
  for (let hop = 0; hop < 5; hop++) {
    const c = checkUrl(url);
    if (!c.ok) throw new Error(c.error);
    const r = await once(c.url, accept, maxBytes);
    if (r.status >= 300 && r.status < 400 && r.headers.location) { url = new URL(String(r.headers.location), c.url).toString(); continue; }
    return r;
  }
  throw new Error("Too many redirects.");
}

/* ------------------------------------------------------------------ reading the page */

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === "#") { const c = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) && c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
const clean = (s: string | undefined, max: number) => { const t = s ? decode(s).replace(/\s+/g, " ").trim() : ""; return t ? t.slice(0, max) : null; };

/** Title, description, picture and site name from a page's own tags. Pure: no network. */
export function parsePreview(html: string, pageUrl: string): Preview {
  const head = html.slice(0, 200_000);
  const meta = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = /(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const val = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (key && val) { const k = (key[1] ?? key[2]).toLowerCase(); if (!meta.has(k)) meta.set(k, val[1] ?? val[2]); }
  }
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  let image: string | null = clean(meta.get("og:image") ?? meta.get("og:image:url") ?? meta.get("twitter:image"), 2000);
  if (image) { try { const u = new URL(image, pageUrl); image = u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null; } catch { image = null; } }
  return {
    title: clean(meta.get("og:title") ?? meta.get("twitter:title") ?? titleTag, 300),
    description: clean(meta.get("og:description") ?? meta.get("twitter:description") ?? meta.get("description"), 600),
    image: image && image.length <= 2000 ? image : null,
    site: clean(meta.get("og:site_name"), 100),
  };
}

export async function fetchPreview(url: string): Promise<{ ok: true; preview: Preview } | { ok: false; error: string }> {
  const c = checkUrl(url);
  if (!c.ok) return c;
  try {
    const r = await safeGet(c.url.toString(), "text/html,application/xhtml+xml");
    if (r.status < 200 || r.status >= 300) return { ok: false, error: `The site answered with an error (${r.status}).` };
    if (!/html|xml/i.test(String(r.headers["content-type"] ?? ""))) return { ok: true, preview: { title: null, description: null, image: null, site: null } };
    return { ok: true, preview: parsePreview(r.body, r.finalUrl.toString()) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not reach that site." };
  }
}

export async function fetchYouTubeTitle(id: string): Promise<string | null> {
  try {
    const r = await safeGet(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`, "application/json", 64 * 1024);
    if (r.status !== 200) return null;
    const t = (JSON.parse(r.body) as { title?: unknown }).title;
    return typeof t === "string" ? t.slice(0, 300) : null;
  } catch { return null; }
}
