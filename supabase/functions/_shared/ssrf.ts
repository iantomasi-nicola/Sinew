/*
  Protection of a server that downloads a page on behalf of a person (SSRF): which addresses and which hosts it may talk to.
  Pure functions, no network: the caller resolves names and fetches. What is NOT covered is said in docs/SECURITY.md
  (DNS rebinding between the check and the connection).
*/

export type UrlProblem = "invalid-url" | "unsupported-scheme" | "credentials" | "forbidden-host" | "unsupported-port";

export type UrlCheck = { readonly ok: true; readonly url: URL } | { readonly ok: false; readonly problem: UrlProblem };

const MAX_URL = 2_048;

/** Names that never belong to the public web, whatever they resolve to. */
const FORBIDDEN_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".corp", ".intranet", ".home.arpa"] as const;
const FORBIDDEN_NAMES = new Set(["localhost", "metadata", "metadata.google.internal"]);

/** The four numbers of a dotted IPv4 address, or `null` when it is not one. */
export function parseIPv4(text: string): readonly [number, number, number, number] | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    out.push(n);
  }
  return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0, out[3] ?? 0];
}

/** True for any IPv4 address that is not plain public unicast: private, loopback, link-local (cloud metadata), CGNAT, reserved, multicast, broadcast. */
export function isForbiddenIPv4(address: string): boolean {
  const p = parseIPv4(address);
  if (p === null) return true;
  const [a, b, c] = p;
  if (a === 0) return true; // "this network", 0.0.0.0
  if (a === 10) return true; // private
  if (a === 127) return true; // loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 169 && b === 254) return true; // link-local, includes 169.254.169.254 (metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol, TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // 6to4 relay (deprecated)
  if (a === 192 && b === 168) return true; // private
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

/** The eight 16-bit groups of an IPv6 address (with `::` and an embedded IPv4 tail expanded), or `null` when it is not one. */
export function parseIPv6(text: string): readonly number[] | null {
  let s = text.toLowerCase();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  if (!/^[0-9a-f:.]+$/.test(s) || !s.includes(":")) return null;
  let tail: number[] = [];
  const lastColon = s.lastIndexOf(":");
  if (s.slice(lastColon + 1).includes(".")) {
    const v4 = parseIPv4(s.slice(lastColon + 1));
    if (v4 === null) return null;
    tail = [v4[0] * 256 + v4[1], v4[2] * 256 + v4[3]];
    s = s.slice(0, lastColon + 1) + "0:0";
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const groups = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    for (const g of part.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = groups(halves[0] ?? "");
  if (head === null) return null;
  let all: number[];
  if (halves.length === 2) {
    const rest = groups(halves[1] ?? "");
    if (rest === null || head.length + rest.length > 7) return null;
    all = [...head, ...new Array<number>(8 - head.length - rest.length).fill(0), ...rest];
  } else {
    if (head.length !== 8) return null;
    all = head;
  }
  if (tail.length === 2) all = [...all.slice(0, 6), tail[0] ?? 0, tail[1] ?? 0];
  return all;
}

const v4Of = (hi: number, lo: number): string => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** True for any IPv6 address that is not plain global unicast, and for IPv6 forms that carry a forbidden IPv4 address (mapped, NAT64, 6to4, Teredo-style prefixes). */
export function isForbiddenIPv6(address: string): boolean {
  const g = parseIPv6(address);
  if (g === null) return true;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  const zeroTo5 = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  if (zeroTo5 && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) return true; // :: and ::1
  if (zeroTo5 && g5 === 0xffff) return isForbiddenIPv4(v4Of(g6, g7)); // ::ffff:a.b.c.d (mapped)
  if (zeroTo5 && g5 === 0) return true; // ::a.b.c.d (deprecated IPv4-compatible)
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return isForbiddenIPv4(v4Of(g6, g7)); // 64:ff9b::/96 (NAT64)
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 1) return true; // 64:ff9b:1::/48 local-use NAT64
  if (g0 === 0x2002) return isForbiddenIPv4(v4Of(g1, g2)); // 6to4 embeds the IPv4 address
  if (g0 === 0x2001 && g1 === 0) return true; // Teredo
  if (g0 === 0x2001 && g1 === 0xdb8) return true; // documentation
  if ((g0 & 0xe000) !== 0x2000) return true; // everything outside 2000::/3 (ULA fc00::/7, link-local fe80::/10, multicast ff00::/8, ...)
  return false;
}

/** True when the text is an IP address (either family) that must not be contacted. A text that is not an address is `false`: names are judged by `checkUrl` and by what they resolve to. */
export function isForbiddenAddress(address: string): boolean {
  if (parseIPv4(address) !== null) return isForbiddenIPv4(address);
  if (address.includes(":")) return isForbiddenIPv6(address);
  return false;
}

/**
 * A page address that this server may start from: http or https, no user name or password, ports 80/443, and a host that is a
 * real public name. The URL parser has already normalised numeric tricks (`2130706433`, `0x7f.1`, `127.1`) to dotted form
 * for http(s), so they are caught as IP literals; literal addresses are refused outright, public or not.
 */
export function checkUrl(raw: string): UrlCheck {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_URL) return { ok: false, problem: "invalid-url" };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, problem: "invalid-url" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, problem: "unsupported-scheme" };
  if (url.username !== "" || url.password !== "") return { ok: false, problem: "credentials" };
  if (url.port !== "" && url.port !== "80" && url.port !== "443") return { ok: false, problem: "unsupported-port" };
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host === "" || host.startsWith("[") || host.includes(":") || parseIPv4(host) !== null) return { ok: false, problem: "forbidden-host" };
  if (FORBIDDEN_NAMES.has(host) || FORBIDDEN_SUFFIXES.some((s) => host.endsWith(s)) || !host.includes(".")) return { ok: false, problem: "forbidden-host" };
  // A name made only of digits and dots that the parser left alone is still numeric: refuse it.
  if (/^[0-9.x]+$/i.test(host)) return { ok: false, problem: "forbidden-host" };
  return { ok: true, url };
}
