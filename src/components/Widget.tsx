import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { api } from "../../convex/_generated/api";
import { mountWidget, type WidgetHandle, type WidgetQuote } from "../widget/core";
import { CONVEX_SITE_URL } from "../lib";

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
      apiBase: CONVEX_SITE_URL,
      onQuote: (q) => cb.current.onQuote?.(q),
      onNudge: (a) => cb.current.onNudge?.(a),
    });
    return () => handle.current?.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.publishableKey]);
  useEffect(() => {
    handle.current?.update({ amount: props.amount, customerId: props.customerId ?? "" });
  }, [props.amount, props.customerId]);
  return <div ref={ref} />;
}

let demoKeyPromise: Promise<string> | null = null;
export function useDemoKey(): string | null {
  const bootstrap = useAction(api.demo.bootstrap);
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    demoKeyPromise ??= bootstrap({}).then((r) => r.publishableKey);
    demoKeyPromise.then(setKey).catch(() => (demoKeyPromise = null));
  }, [bootstrap]);
  return key;
}
