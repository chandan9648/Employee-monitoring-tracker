// Pure IP allow-list rules (no Firebase imports; unit-tested in ip-core.test.ts). Client-safe.
//
// A rule is an exact IPv4 address (49.36.12.7), an IPv4 range in CIDR form (49.36.12.0/24), an exact IPv6
// address, or an IPv6 range (2401:4900:8f5c:54d4::/64 = every device on that network; IPv6 devices rotate their
// own address, so a /64 is the practical choice). The IP checked is the public address the server sees (the office / mobile network's), not the
// device's private LAN address, which browsers don't reveal.

export const MAX_IP_RULES = 20;

const V4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const V6 = /^[0-9a-f:]+$/;

/** Canonical form of an address from a header or user input: trims, drops IPv4 ports, ::ffff: prefixes and brackets. */
export function normalizeIp(raw: string): string {
  let s = (raw || "").trim().toLowerCase();
  if (s.startsWith("[")) s = s.slice(1, s.indexOf("]") > 0 ? s.indexOf("]") : undefined);
  s = s.replace(/%[0-9a-z]+$/, ""); // IPv6 zone index (fe80::1%27)
  if (s.startsWith("::ffff:") && V4.test(s.slice(7))) s = s.slice(7);
  const port = s.match(/^(\d+\.\d+\.\d+\.\d+):\d+$/);
  if (port) s = port[1];
  return s;
}

export const isIpv4 = (s: string) => V4.test(s);
export function isIpv6(s: string) {
  if (!V6.test(s) || !s.includes(":") || (s.match(/::/g) || []).length > 1) return false;
  const groups = s.split(":");
  return groups.every(g => g.length <= 4) && (s.includes("::") ? groups.length <= 8 : groups.length === 8);
}

/** Normalized rule, or null when it isn't a valid IPv4 / IPv4 CIDR / IPv6 address. */
export function parseIpRule(raw: string): string | null {
  const s = normalizeIp(raw);
  const cidr = s.match(/^(.+)\/(\d{1,3})$/);
  if (cidr) {
    const bits = Number(cidr[2]);
    if (isIpv4(cidr[1])) return bits <= 32 ? `${cidr[1]}/${bits}` : null;
    return isIpv6(cidr[1]) && bits <= 128 ? `${cidr[1]}/${bits}` : null;
  }
  return isIpv4(s) || isIpv6(s) ? s : null;
}

/** 128-bit value of an IPv6 address (validated by isIpv6). */
function v6ToBig(ip: string): bigint {
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [], t = ip.includes("::") && tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...h, ...Array(8 - h.length - t.length).fill("0"), ...t] : h;
  return groups.reduce((a, g) => (a << BigInt(16)) + BigInt(parseInt(g || "0", 16)), BigInt(0));
}

/** The /64 network of an IPv6 address, e.g. 2401:4900:8f5c:54d4::/64 (null for IPv4). */
export function ipv6Network64(ip: string): string | null {
  const a = normalizeIp(ip);
  if (!isIpv6(a)) return null;
  const v = v6ToBig(a) >> BigInt(64);
  const g = [3, 2, 1, 0].map(i => ((v >> BigInt(16 * i)) & BigInt(0xffff)).toString(16));
  return `${g.join(":")}::/64`;
}

const v4ToInt = (ip: string) => ip.split(".").reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;

/** Does the address match one rule? */
export function ipMatches(ip: string, rule: string): boolean {
  const addr = normalizeIp(ip);
  const cidr = rule.match(/^(.+)\/(\d{1,3})$/);
  if (!cidr) return addr === rule || (isIpv6(addr) && isIpv6(rule) && v6ToBig(addr) === v6ToBig(rule));
  const bits = Number(cidr[2]);
  if (isIpv6(cidr[1])) {
    if (!isIpv6(addr)) return false;
    const shift = BigInt(128 - bits);
    return (v6ToBig(addr) >> shift) === (v6ToBig(cidr[1]) >> shift);
  }
  if (!isIpv4(addr)) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (v4ToInt(addr) & mask) === (v4ToInt(cidr[1]) & mask);
}

/** No rules = any network is allowed. */
export const ipAllowed = (ip: string, rules: readonly string[] | null | undefined) => !rules?.length || rules.some(r => ipMatches(ip, r));

/**
 * Turns what someone types in the "IPv6 network" box into a /64 rule. Accepts the network part on its own
 * (2401:4900:8f5c:54d4), with a typed "::" or "::/64" suffix, or a whole address copied from ipconfig
 * (2401:4900:8f5c:54d4:f468:1303:692e:b0f5), whose first four groups are its network. Null when invalid.
 */
export function ipv6NetworkRule(input: string): string | null {
  const s = normalizeIp(input).replace(/(::)?\/64$/, "").replace(/::$/, "");
  if (/^[0-9a-f]{1,4}(:[0-9a-f]{1,4}){3}$/.test(s)) return ipv6Network64(`${s}::`);
  return isIpv6(s) && !/^(fe80|::1$)/.test(s) ? ipv6Network64(s) : null;
}
