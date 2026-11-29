import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { ipInCidrs } from "./paddle";

describe("ipInCidrs", () => {
  const cidrs = ["34.232.58.13/32", "100.20.172.0/24"];
  it("matches exact and range members", () => {
    expect(ipInCidrs("34.232.58.13", cidrs)).toBe(true);
    expect(ipInCidrs("100.20.172.200", cidrs)).toBe(true);
  });
  it("rejects everything else", () => {
    expect(ipInCidrs("34.232.58.14", cidrs)).toBe(false);
    expect(ipInCidrs("100.20.173.1", cidrs)).toBe(false);
    expect(ipInCidrs("", cidrs)).toBe(false);
    expect(ipInCidrs("not-an-ip", cidrs)).toBe(false);
    expect(ipInCidrs("1.2.3.4, 34.232.58.13", cidrs)).toBe(false);
  });
});
