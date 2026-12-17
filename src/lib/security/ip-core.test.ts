// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { ipAllowed, ipMatches, ipv6Network64, ipv6NetworkRule, normalizeIp, parseIpRule } from "./ip-core.ts";

test("IP rules: valid forms are normalized, invalid ones refused", () => {
  assert.equal(parseIpRule(" 49.36.12.7 "), "49.36.12.7");
  assert.equal(parseIpRule("49.36.12.0/24"), "49.36.12.0/24");
  assert.equal(parseIpRule("::ffff:49.36.12.7"), "49.36.12.7");
  assert.equal(parseIpRule("2401:4900:1C5A::1"), "2401:4900:1c5a::1");
  assert.equal(parseIpRule("2001:db8:0:0:0:0:0:1"), "2001:db8:0:0:0:0:0:1");
  for (const bad of ["", "256.1.1.1", "1.2.3", "1.2.3.4/33", "abc", "1.2.3.4.5", "01.2.3.4", "2001::db8::1", "2001:db8/64", "local"]) assert.equal(parseIpRule(bad), null, bad);
});

test("IP matching: exact, CIDR range, IPv6, header quirks", () => {
  assert.equal(normalizeIp("49.36.12.7:51234"), "49.36.12.7");
  assert.equal(normalizeIp("[2401:4900::1]"), "2401:4900::1");
  assert.equal(ipMatches("49.36.12.7", "49.36.12.7"), true);
  assert.equal(ipMatches("49.36.12.8", "49.36.12.7"), false);
  assert.equal(ipMatches("49.36.12.200", "49.36.12.0/24"), true);
  assert.equal(ipMatches("49.36.13.1", "49.36.12.0/24"), false);
  assert.equal(ipMatches("10.0.0.1", "0.0.0.0/0"), true);
  assert.equal(ipMatches("::ffff:49.36.12.7", "49.36.12.7"), true);
  assert.equal(ipMatches("2401:4900::1", "49.36.12.0/24"), false);
  assert.equal(ipMatches("2401:4900::1", "2401:4900::1"), true);
});

test("an empty list allows every network; otherwise only listed ones", () => {
  assert.equal(ipAllowed("1.2.3.4", []), true);
  assert.equal(ipAllowed("1.2.3.4", undefined), true);
  assert.equal(ipAllowed("1.2.3.4", ["5.6.7.8", "1.2.3.0/29"]), true);
  assert.equal(ipAllowed("1.2.3.9", ["5.6.7.8", "1.2.3.0/29"]), false);
  assert.equal(ipAllowed("local", ["1.2.3.4"]), false);
});

test("IPv6 ranges: a /64 covers every device on that network, rotating addresses included", () => {
  const net = "2401:4900:8f5c:54d4::/64";
  assert.equal(parseIpRule(net), net);
  assert.equal(parseIpRule("2401:4900:8f5c:54d4::/129"), null);
  assert.equal(ipv6Network64("2401:4900:8f5c:54d4:14dc:1cee:50a5:8528"), net);
  assert.equal(ipv6Network64("49.36.12.7"), null);
  assert.equal(ipMatches("2401:4900:8f5c:54d4:f468:1303:692e:b0f5", net), true); // the device's own address
  assert.equal(ipMatches("2401:4900:8f5c:54d4:14dc:1cee:50a5:8528", net), true); // its temporary (rotating) one
  assert.equal(ipMatches("2401:4900:8f5c:54d5::1", net), false); // a different network
  assert.equal(ipMatches("192.168.1.17", net), false);
  assert.equal(ipMatches("2001:0db8:0000::0001", "2001:db8::1"), true); // same address, different spelling
  assert.equal(normalizeIp("fe80::f468:1303:692e:b0f5%27"), "fe80::f468:1303:692e:b0f5");
});

test("IPv6 network box: only the first four groups are needed, ::/64 is added", () => {
  const net = "2401:4900:8f5c:54d4::/64";
  for (const typed of ["2401:4900:8f5c:54d4", " 2401:4900:8F5C:54D4 ", "2401:4900:8f5c:54d4::", "2401:4900:8f5c:54d4::/64", "2401:4900:8f5c:54d4:f468:1303:692e:b0f5", "2401:4900:8f5c:54d4:14dc:1cee:50a5:8528"]) {
    assert.equal(ipv6NetworkRule(typed), net, typed);
  }
  for (const bad of ["", "2401:4900:8f5c", "192.168.1.17", "fe80::f468:1303:692e:b0f5%27", "2401:4900:8f5c:54d4:zz", "hello"]) assert.equal(ipv6NetworkRule(bad), null, bad);
});
