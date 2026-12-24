import { useSearchParams } from "react-router-dom";
import type { Merchant } from "./AppShell";

export type Env = "live" | "test" | "sandbox";
const LABEL: Record<Env, string> = { live: "Live", test: "Razorpay test", sandbox: "Sandbox" };

/** Which payments to show. Starts on whatever the store is set up for; kept in the URL so links keep it. */
export function useEnv(merchant: Merchant): [Env, (e: Env) => void] {
  const [sp, setSp] = useSearchParams();
  const v = sp.get("env");
  const env: Env = v === "live" || v === "test" || v === "sandbox" ? v : (merchant.razorpay?.mode ?? "sandbox");
  return [env, (e) => setSp((p) => { p.set("env", e); p.delete("id"); return p; })];
}

export function EnvSwitch({ value, onChange }: { value: Env; onChange: (e: Env) => void }) {
  return <Segmented label="Payments to show" options={(["live", "test", "sandbox"] as const).map((e) => ({ value: e, label: LABEL[e] }))} value={value} onChange={onChange} />;
}

export function Segmented<T extends string | number>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-[0.625rem] border border-line bg-surface p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className={`cursor-pointer whitespace-nowrap rounded-[0.5rem] px-3 py-1.5 text-[0.8125rem] font-semibold ${o.value === value ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
