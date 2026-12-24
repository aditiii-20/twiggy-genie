"use client";

import { useEffect, useRef, useState } from "react";
import type { Order } from "./api";

const NEWS: Record<string, (restaurant: string) => string> = {
  ACCEPTED: (r) => `${r} has accepted your order.`,
  PREPARING: () => "Your food is being cooked now.",
  OUT_FOR_DELIVERY: () => "Your food is on its way.",
  DELIVERED: () => "Your food has arrived. Enjoy!",
};

export interface News {
  key: string;
  text: string;
}

/** Listens to the server for one order. Each change arrives at the moment it happens, without asking. */
export function useTracking(order: Order | null, onChange: (order: Order) => void, onNews: (news: News) => void) {
  const id = order && order.status !== "DELIVERED" && order.status !== "CANCELLED" ? order.orderId : null;
  const known = useRef<string | null>(null);
  const handlers = useRef({ onChange, onNews });
  useEffect(() => {
    handlers.current = { onChange, onNews };
  }, [onChange, onNews]);

  useEffect(() => {
    if (id === null) return;
    known.current = null;
    const source = new EventSource(`/api/orders/${id}/events`);
    source.addEventListener("status", (event) => {
      const next = JSON.parse(event.data) as Order;
      // The first message says where things stand. Only what happens after it is news.
      if (known.current !== null && known.current !== next.status) {
        const text = NEWS[next.status]?.(next.restaurant.name);
        if (text) handlers.current.onNews({ key: `${id}:${next.status}`, text });
      }
      known.current = next.status;
      handlers.current.onChange(next);
      if (next.status === "DELIVERED" || next.status === "CANCELLED") source.close();
    });
    return () => source.close();
  }, [id]);
}

/** Counts down between changes, without asking the server. */
export function useMinutesLeft(arrivesAt: string | null): number {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [arrivesAt]);
  if (arrivesAt === null || now === null) return 0;
  return Math.max(1, Math.ceil((Date.parse(arrivesAt) - now) / 60_000));
}
