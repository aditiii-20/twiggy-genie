import * as cancel from "@/app/api/orders/[id]/cancel/route";
import * as cart from "@/app/api/cart/route";
import * as cartItem from "@/app/api/cart/items/[dishId]/route";
import * as cartItems from "@/app/api/cart/items/route";
import * as chat from "@/app/api/chat/route";
import * as demo from "@/app/api/auth/demo/route";
import * as dishes from "@/app/api/dishes/route";
import * as evalToken from "@/app/api/eval/token/route";
import * as login from "@/app/api/auth/login/route";
import * as logout from "@/app/api/auth/logout/route";
import * as me from "@/app/api/me/route";
import * as menu from "@/app/api/restaurants/[id]/menu/route";
import * as onOffer from "@/app/api/on-offer/route";
import * as order from "@/app/api/orders/[id]/route";
import * as orders from "@/app/api/orders/route";
import * as preview from "@/app/api/orders/preview/route";
import * as register from "@/app/api/auth/register/route";
import * as restaurants from "@/app/api/restaurants/route";
import * as token from "@/app/api/me/tokens/[id]/route";
import * as tokens from "@/app/api/me/tokens/route";

/** Most specific first. `:name` matches one path segment. */
const ROUTES: [string, object][] = [
  ["/api/chat", chat], ["/api/auth/demo", demo],
  ["/api/auth/register", register], ["/api/auth/login", login], ["/api/auth/logout", logout],
  ["/api/me/tokens/:id", token], ["/api/me/tokens", tokens], ["/api/me", me], ["/api/eval/token", evalToken],
  ["/api/cart/items/:dishId", cartItem], ["/api/cart/items", cartItems], ["/api/cart", cart],
  ["/api/orders/preview", preview], ["/api/orders/:id/cancel", cancel], ["/api/orders/:id", order], ["/api/orders", orders],
  ["/api/restaurants/:id/menu", menu], ["/api/restaurants", restaurants], ["/api/dishes", dishes], ["/api/on-offer", onOffer],
];

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
export type HeaderMap = Record<string, string>;

/** Like fetch, but answered by our route handlers. For code that streams, such as the chat. */
export const routeFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const [, handlers] = ROUTES.find(([pattern]) => pattern === url.pathname)!;
  const headers = new Headers(init?.headers);
  headers.set("host", url.host);
  return (handlers as Record<string, Handler>)[init?.method ?? "GET"]!(new Request(url, { ...init, headers }), { params: Promise.resolve({}) });
};

/** Calls the real route handlers, as a browser (keeps cookies) or with a bearer token. */
export class Client {
  cookie = "";
  constructor(private readonly headers: HeaderMap = {}) {}

  static bearer = (value: string, extra: HeaderMap = {}) => new Client({ Authorization: `Bearer ${value}`, ...extra });

  async call(method: string, path: string, body?: unknown, extra: HeaderMap = {}) {
    const url = new URL(path, "http://twiggy.test");
    for (const [pattern, handlers] of ROUTES) {
      const names = [...pattern.matchAll(/:(\w+)/g)].map((m) => m[1]!);
      const match = new RegExp(`^${pattern.replace(/:\w+/g, "([^/]+)")}$`).exec(url.pathname);
      if (!match) continue;
      const handler = (handlers as Record<string, Handler>)[method];
      if (!handler) throw new Error(`${method} ${pattern} doesn't exist`);
      const headers = { host: "twiggy.test", ...(this.cookie ? { cookie: this.cookie } : {}), ...this.headers, ...extra };
      const init = { method, headers, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) };
      const response = await handler(new Request(url, init), { params: Promise.resolve(Object.fromEntries(names.map((n, i) => [n, match[i + 1]!]))) });
      const setCookie = response.headers.get("set-cookie");
      if (setCookie) this.cookie = setCookie.split(";")[0]!.endsWith("=") ? "" : setCookie.split(";")[0]!;
      return { status: response.status, body: await response.json(), headers: response.headers, setCookie };
    }
    throw new Error(`No route for ${path}`);
  }
}
