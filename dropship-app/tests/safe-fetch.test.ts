import { describe, expect, it } from "vitest";
import { assertPublicUrl, isBlockedAddress } from "../app/lib/safe-fetch.server";

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.10", "169.254.169.254", "100.64.1.1",
    "0.0.0.0", "224.0.0.1", "::", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "fe80::1",
    "fd00::1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::1",
  ])("blocks %s", (ip) => expect(isBlockedAddress(ip)).toBe(true));

  it.each(["8.8.8.8", "47.246.136.1", "2606:4700::1111"])("allows %s", (ip) =>
    expect(isBlockedAddress(ip)).toBe(false));
});

describe("assertPublicUrl", () => {
  it.each([
    "file:///etc/passwd",
    "http://localhost/",
    "http://api.internal/",
    "http://[::1]/",
    "http://[::ffff:7f00:1]/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://169.254.169.254/latest/meta-data/",
    "https://www.aliexpress.com:8443/item/1.html",
    "https://user:pw@www.temu.com/",
  ])("rejects %s", (url) => expect(() => assertPublicUrl(url)).toThrow());

  it("accepts a public supplier link", () => {
    expect(assertPublicUrl("https://www.alibaba.com/product-detail/x_1600512345678.html").hostname).toBe(
      "www.alibaba.com",
    );
  });

});
