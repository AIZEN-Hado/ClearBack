import { useEffect, useRef, useState } from "react";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api";
import { mountWidget, type WidgetHandle, type WidgetQuote } from "../widget/core";
import { CONVEX_URL, PUBLIC_API } from "../lib";

export function ClearbackWidget(props: { publishableKey: string; amount: number; customerId?: string; onQuote?: (q: WidgetQuote | null) => void; onNudge?: (add: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const handle = useRef<WidgetHandle | null>(null);
  const cb = useRef(props);
  cb.current = props;
  useEffect(() => {
    if (!ref.current) return;
    handle.current = mountWidget(ref.current, {
      key: props.publishableKey,
      amount: props.amount,
      customerId: props.customerId,
      apiBase: PUBLIC_API, // same origin on prod (Worker proxies /v1), so no CORS preflight
      onQuote: (q) => cb.current.onQuote?.(q),
      onNudge: (a) => cb.current.onNudge?.(a),
    });
    return () => handle.current?.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.publishableKey]);
  useEffect(() => {
    handle.current?.update({ amount: props.amount, customerId: props.customerId ?? "" });
  }, [props.amount, props.customerId]);
  return <div ref={ref} style={{ "--cb-size": "0.9375rem", "--cb-font": "var(--font-sans)" } as React.CSSProperties} />;
}

let demoKeyPromise: Promise<string> | null = null;
export function useDemoKey(): string | null {
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    // Plain HTTP, not the websocket client: that waits for the auth session and delayed the demo by ~6s.
    demoKeyPromise ??= new ConvexHttpClient(CONVEX_URL).action(api.demo.bootstrap, {}).then((r) => r.publishableKey);
    demoKeyPromise.then(setKey).catch(() => (demoKeyPromise = null));
  }, []);
  return key;
}
