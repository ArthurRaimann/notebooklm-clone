import { isIP } from "node:net";

/**
 * True for addresses a server-side fetch must never reach: loopback, private,
 * link-local (cloud metadata), CGNAT, multicast, reserved and their IPv6 forms.
 */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateV4(address);
  if (version === 6) return isPrivateV6(address);
  return true; // not an IP literal → treat as unsafe
}

function isPrivateV4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast + reserved + broadcast
  );
}

function isPrivateV6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  // IPv4-mapped / translated (::ffff:a.b.c.d)
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateV4(mapped[1]);
  if (lower.startsWith("::ffff:")) return true;
  const first = parseInt(lower.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (first & 0xff00) === 0xff00 || // multicast
    lower.startsWith("64:ff9b:") || // NAT64
    lower.startsWith("2001:db8:") // documentation
  );
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

/** Static checks that need no DNS: scheme, credentials, port, IP literals. */
export function checkUrlShape(raw: string): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "That doesn't look like a valid URL." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "Only http and https links are supported." };
  }
  if (url.username || url.password) return { ok: false, reason: "Links with credentials are not allowed." };
  if (url.port && url.port !== "80" && url.port !== "443") {
    return { ok: false, reason: "Only standard web ports are allowed." };
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    return { ok: false, reason: "This address is not reachable." };
  }
  if (isIP(host) && isPrivateAddress(host)) return { ok: false, reason: "This address is not reachable." };
  return { ok: true, url };
}

/**
 * Turns user input into an http(s) URL string: bare domains (and host:port) get https://,
 * any other scheme (file:, ftp:, javascript:, …) is rejected with null instead of rewritten.
 */
export function normalizeUrlInput(input: string): string | null {
  const raw = input.trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/]+:\d+(\/|$)/.test(raw);
  return hasScheme ? null : `https://${raw}`;
}
