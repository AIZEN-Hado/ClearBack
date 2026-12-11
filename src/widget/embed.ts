import { mountWidget, type WidgetOptions, type WidgetHandle } from "./core";

const script = document.currentScript as HTMLScriptElement | null;
const defaultBase = script?.src ? new URL(script.src).origin : location.origin;

function mount(target: string | HTMLElement, opts: WidgetOptions): WidgetHandle {
  const el = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
  if (!el) throw new Error(`Clearback: no element matches ${String(target)}`);
  return mountWidget(el, { apiBase: defaultBase, ...opts });
}

function autoMount() {
  document.querySelectorAll<HTMLElement>("[data-clearback-key]").forEach((el) => {
    if (el.dataset.clearbackMounted) return;
    el.dataset.clearbackMounted = "1";
    const handle = mount(el, {
      key: el.dataset.clearbackKey!,
      amount: Number(el.dataset.clearbackAmount ?? 0),
      customerId: el.dataset.clearbackCustomer,
      accent: el.dataset.clearbackAccent,
      onQuote: (q) => el.dispatchEvent(new CustomEvent("clearback:quote", { detail: q, bubbles: true })),
    });
    (el as any).clearback = handle;
  });
}

(window as any).Clearback = { mount, version: "1" };
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", autoMount);
else autoMount();
