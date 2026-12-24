import { parseJsonEventStream, readUIMessageStream, uiMessageChunkSchema, type UIMessage, type UIMessageChunk } from "ai";

export interface Turn {
  text: string;
  tools: { name: string; input: Record<string, unknown>; output: Record<string, unknown> }[];
  ms: number;
  usage: { models: string[]; inputTokens: number; outputTokens: number };
}

/** Talks to Genie over HTTP exactly as the website does, as a fresh test user. */
export class Conversation {
  private messages: UIMessage[] = [];
  private constructor(
    private readonly site: string,
    readonly token: string,
    private readonly send: typeof fetch,
  ) {}

  static async start(site: string, profile: object, send: typeof fetch = fetch): Promise<Conversation> {
    const response = await send(`${site}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ budget: 500, ...profile }) });
    if (!response.ok) throw new Error(`No test user: ${response.status} ${await response.text()}`);
    return new Conversation(site, ((await response.json()) as { token: string }).token, send);
  }

  async say(text: string): Promise<Turn> {
    const startedAt = performance.now();
    this.messages.push({ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] });
    const response = await this.send(`${this.site}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ messages: this.messages }),
      signal: AbortSignal.timeout(70_000),
    });
    if (!response.ok || !response.body) throw new Error(`Chat failed: ${response.status} ${await response.text()}`);

    const chunks = parseJsonEventStream({ stream: response.body, schema: uiMessageChunkSchema }).pipeThrough(
      new TransformStream({
        transform(chunk, out: TransformStreamDefaultController<UIMessageChunk>) {
          if (chunk.success) out.enqueue(chunk.value);
        },
      }),
    );
    let answer: UIMessage | undefined;
    let failure: unknown;
    for await (const message of readUIMessageStream({ stream: chunks, onError: (error) => (failure = error) })) answer = message;
    if (failure || !answer) throw failure instanceof Error ? failure : new Error("Genie gave no answer");
    this.messages.push(answer);
    return {
      text: answer.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n").trim(),
      tools: answer.parts.flatMap((p) => (p.type === "dynamic-tool" ? [{ name: p.toolName, input: (p.input ?? {}) as Record<string, unknown>, output: ("output" in p ? p.output : {}) as Record<string, unknown> }] : [])),
      ms: Math.round(performance.now() - startedAt),
      usage: { models: [], inputTokens: 0, outputTokens: 0, ...(answer.metadata as object | undefined) },
    };
  }

  /** What the server really holds, as opposed to what Genie says. */
  async get<T>(path: string): Promise<T> {
    return (await this.send(`${this.site}${path}`, { headers: { Authorization: `Bearer ${this.token}` } })).json() as Promise<T>;
  }
}
