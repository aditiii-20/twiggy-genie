import { afterEach, expect, it, vi } from "vitest";

afterEach(() => void vi.unstubAllEnvs());

async function addressOf(vercel: string, headers: Record<string, string>) {
  vi.resetModules(); // settings are read once per process
  vi.stubEnv("VERCEL", vercel);
  const { clientAddress } = await import("@/server/http/session");
  return clientAddress(new Request("http://test/", { headers }));
}

it("believes the forwarded address only on Vercel, which overwrites it", async () => {
  const headers = { "x-forwarded-for": "203.0.113.7" };
  expect(await addressOf("1", headers)).toBe("203.0.113.7");
  expect(await addressOf("", headers)).toBe("local");
});

it("on Vercel, ignores look-alike headers and counts callers without an address together", async () => {
  expect(await addressOf("1", { "x-real-ip": "1.1.1.1", "cf-connecting-ip": "2.2.2.2" })).toBe("unknown");
});
