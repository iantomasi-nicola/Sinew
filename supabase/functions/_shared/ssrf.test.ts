import { describe, expect, it } from "vitest";
import { checkUrl, isForbiddenAddress, isForbiddenIPv4, isForbiddenIPv6, parseIPv6 } from "./ssrf.ts";

describe("isForbiddenIPv4", () => {
  it.each([
    "127.0.0.1", "127.255.255.254", "0.0.0.0", "10.0.0.1", "10.255.1.1", "169.254.169.254", "169.254.0.1", "172.16.0.1", "172.31.255.255",
    "192.168.1.5", "100.64.0.1", "100.127.255.255", "192.0.0.1", "192.0.2.1", "198.18.0.1", "198.51.100.1", "203.0.113.9", "224.0.0.1", "239.1.1.1", "240.0.0.1", "255.255.255.255",
  ])("refuses %s", (ip) => expect(isForbiddenIPv4(ip)).toBe(true));

  it.each(["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.255.255", "172.32.0.1", "100.63.255.255", "100.128.0.1", "169.253.1.1", "11.0.0.1", "192.167.1.1", "151.101.1.1"])("accepts the public %s", (ip) => expect(isForbiddenIPv4(ip)).toBe(false));

  it("refuses anything that is not a well-formed address", () => {
    for (const bad of ["", "1.2.3", "1.2.3.4.5", "256.1.1.1", "a.b.c.d", "1.2.3.-4"]) expect(isForbiddenIPv4(bad)).toBe(true);
  });
});

describe("isForbiddenIPv6", () => {
  it.each([
    "::", "::1", "[::1]", "fe80::1", "fe80::1%eth0", "fc00::1", "fd12:3456:789a::1", "ff02::1",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "::ffff:a9fe:a9fe", "::ffff:10.0.0.1", "::127.0.0.1",
    "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2002:a9fe:a9fe::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "2001:db8::1",
  ])("refuses %s", (ip) => expect(isForbiddenIPv6(ip)).toBe(true));

  it.each(["2606:4700:4700::1111", "2001:4860:4860::8888", "2a00:1450:4001:81b::200e", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1"])("accepts the public %s", (ip) => expect(isForbiddenIPv6(ip)).toBe(false));

  it("parses the shorthand forms", () => {
    expect(parseIPv6("::1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6("1::")).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
    expect(parseIPv6("1:2:3:4:5:6:1.2.3.4")).toEqual([1, 2, 3, 4, 5, 6, 0x0102, 0x0304]);
    expect(parseIPv6("1:2:3")).toBeNull();
    expect(parseIPv6("1::2::3")).toBeNull();
    expect(parseIPv6("12345::1")).toBeNull();
  });

  it("refuses what it cannot read", () => expect(isForbiddenIPv6("zz::1")).toBe(true));
});

describe("isForbiddenAddress", () => {
  it("dispatches by family and leaves names alone", () => {
    expect(isForbiddenAddress("10.1.2.3")).toBe(true);
    expect(isForbiddenAddress("fe80::1")).toBe(true);
    expect(isForbiddenAddress("93.184.216.34")).toBe(false);
    expect(isForbiddenAddress("example.com")).toBe(false);
  });
});

describe("checkUrl", () => {
  const problem = (raw: string) => {
    const r = checkUrl(raw);
    return r.ok ? "ok" : r.problem;
  };

  it("accepts a public http or https page and keeps the address", () => {
    const r = checkUrl("https://ricette.example.com/torta?id=2#x");
    expect(r.ok && r.url.hostname).toBe("ricette.example.com");
    expect(problem("http://ricette.example.com:80/a")).toBe("ok");
    expect(problem("https://ricette.example.com:443/a")).toBe("ok");
  });

  it("refuses other schemes", () => {
    for (const raw of ["file:///etc/passwd", "ftp://example.com/a", "gopher://example.com", "javascript:alert(1)", "data:text/html,x"]) expect(problem(raw)).toBe("unsupported-scheme");
  });

  it("refuses user names and passwords, and unusual ports", () => {
    expect(problem("https://user:pw@example.com/")).toBe("credentials");
    expect(problem("https://user@example.com/")).toBe("credentials");
    for (const raw of ["https://example.com:8080/", "http://example.com:22/", "https://example.com:6379/"]) expect(problem(raw)).toBe("unsupported-port");
  });

  it("refuses IP literals in every spelling, which the URL parser normalises to dotted form", () => {
    for (const raw of [
      "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.1/", "http://192.168.1.1/", "http://8.8.8.8/",
      "http://2130706433/", "http://0x7f.0.0.1/", "http://0177.0.0.1/", "http://127.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[fe80::1]/", "http://0/",
    ]) expect(problem(raw), raw).toBe("forbidden-host");
  });

  it("refuses names that are local by their form", () => {
    for (const raw of ["http://localhost/", "http://LOCALHOST./", "http://foo.localhost/", "http://printer.local/", "http://db.internal/", "http://metadata.google.internal/", "http://intranet/", "http://nas.lan/", "http://x.home.arpa/"]) expect(problem(raw), raw).toBe("forbidden-host");
  });

  it("refuses what is not an address", () => {
    for (const raw of ["", "not a url", "https://", "//example.com", "https://exa mple.com"]) expect(problem(raw), raw).toBe("invalid-url");
    expect(problem(`https://example.com/${"a".repeat(2_100)}`)).toBe("invalid-url");
  });
});
