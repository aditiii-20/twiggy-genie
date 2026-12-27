import type { LanguageModelV4 } from "@ai-sdk/provider";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { firstAvailable } from "@/server/agent/models";
import { scripted, type Move } from "../integration/fake-model";

let id = 0;
/** A new name each time, because failed models rest and tests share that memory. */
const model = (...moves: Move[]) => scripted(moves, `model-${++id}`);
const logged: string[] = [];
beforeEach(() => void vi.spyOn(console, "warn").mockImplementation((line) => void logged.push(String(line))));
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const options = { prompt: [] };
async function answer(from: LanguageModelV4, signal?: AbortSignal): Promise<string> {
  const { stream } = await from.doStream({ ...options, abortSignal: signal });
  let text = "";
  const reader = stream.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) if (next.value.type === "text-delta") text += next.value.delta;
  return text;
}
const overloaded = Object.assign(new Error("quota for project 12345 used up"), { statusCode: 429 });

it("uses the first model while it works, and loses none of its answer", async () => {
  const [a, b] = [model({ say: "from a" }), model({ say: "from b" })];
  expect(await answer(firstAvailable([a.model, b.model]))).toBe("from a");
  expect(b.seen).toHaveLength(0);
});

it("moves on when a model is out of quota, and leaves it alone for a minute", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const [a, b] = [model({ fail: overloaded }, { say: "a again" }), model({ say: "b1" }, { say: "b2" })];
  const both = firstAvailable([a.model, b.model]);
  expect([await answer(both), await answer(both)]).toEqual(["b1", "b2"]);
  expect(a.seen).toHaveLength(1);
  vi.setSystemTime(Date.now() + 61_000);
  expect(await answer(both)).toBe("a again");
  expect(logged.join()).toMatch(/"genie.model_failed".*"reason":"429"/);
  expect(logged.join()).not.toContain("12345");
});

it("moves on when a model starts but says nothing", async () => {
  const [a, b] = [model({ hang: true }), model({ say: "from b" })];
  expect(await answer(firstAvailable([a.model, b.model], 50))).toBe("from b");
});

it("gives every model a second chance after a pause", async () => {
  const [a, b] = [model({ fail: overloaded }, { say: "a, second time" }), model({ fail: overloaded })];
  expect(await answer(firstAvailable([a.model, b.model], 50, 1))).toBe("a, second time");
});

it("goes back to a resting model when the only one awake fails too", async () => {
  const [a, b] = [model({ fail: overloaded }, { say: "a again" }), model({ say: "b1" }, { fail: overloaded })];
  const both = firstAvailable([a.model, b.model], 50, 60_000); // a pause this long would fail the test
  expect([await answer(both), await answer(both)]).toEqual(["b1", "a again"]);
});

it("reports the failure if none answers, and still tries next time", async () => {
  const a = model({ fail: overloaded }, { fail: overloaded }, { say: "recovered" });
  const only = firstAvailable([a.model], 50, 1);
  await expect(answer(only)).rejects.toBe(overloaded);
  expect(await answer(only)).toBe("recovered");
});

it("doesn't try the others when the person has left", async () => {
  const [a, b] = [model({ hang: true }), model({ say: "nobody is listening" })];
  const gone = new AbortController();
  setTimeout(() => gone.abort(), 20);
  await expect(answer(firstAvailable([a.model, b.model], 5_000), gone.signal)).rejects.toThrow();
  expect(b.seen).toHaveLength(0);
});
