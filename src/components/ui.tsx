import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { Link } from "react-router-dom";
import { copy } from "../lib";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "default" | "ghost" | "danger"; size?: "sm" | "md" };
export function Button({ variant = "default", size = "md", className = "", ...p }: BtnProps) {
  const v = {
    primary: "bg-accent border-accent text-white hover:brightness-110",
    default: "bg-surface border-line text-ink hover:border-ink",
    ghost: "bg-transparent border-transparent text-muted hover:text-ink",
    danger: "bg-surface border-line text-bad hover:border-bad",
  }[variant];
  const s = size === "sm" ? "px-3 py-1.5 text-[0.8125rem]" : "px-4 py-2.5 text-[0.9375rem]";
  return <button {...p} className={`inline-flex items-center justify-center gap-2 rounded-[0.625rem] border font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${v} ${s} ${className}`} />;
}

export function LinkButton({ to, variant = "default", children, className = "" }: { to: string; variant?: "primary" | "default"; children: ReactNode; className?: string }) {
  const v = variant === "primary" ? "bg-accent border-accent text-white hover:brightness-110" : "bg-surface border-line text-ink hover:border-ink";
  return (
    <Link to={to} className={`inline-flex items-center justify-center gap-2 rounded-[0.625rem] border px-5 py-3 text-[0.9375rem] font-semibold no-underline transition ${v} ${className}`}>
      {children}
    </Link>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`relative min-w-0 rounded-[0.875rem] border border-line bg-surface p-5 shadow-[0_1px_0_var(--line)] ${className}`}>{children}</div>;
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`text-[0.8125rem] font-semibold text-muted ${className}`}>{children}</div>;
}

export function Pill({ tone = "info", children }: { tone?: "good" | "warn" | "bad" | "info" | "plain"; children: ReactNode }) {
  const t = { good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", info: "bg-accent-soft text-accent", plain: "bg-paper text-muted" }[tone];
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[0.75rem] font-semibold leading-none ${t}`}>{children}</span>;
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor: string }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={htmlFor} className="text-[0.75rem] font-semibold text-muted">
        {label}
      </label>
      {children}
      {hint ? <div className="text-[0.75rem] text-muted">{hint}</div> : null}
    </div>
  );
}

export function Input(p: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={`w-full rounded-[0.5625rem] border border-line bg-paper px-2.5 py-2 text-[0.875rem] text-ink disabled:opacity-50 ${p.className ?? ""}`} />;
}
export function Select(p: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={`w-full rounded-[0.5625rem] border border-line bg-paper px-2.5 py-2 text-[0.875rem] text-ink disabled:opacity-50 ${p.className ?? ""}`} />;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [state, setState] = useState<"idle" | "done" | "fail">("idle");
  return (
    <Button
      size="sm"
      type="button"
      onClick={async () => {
        setState((await copy(text)) ? "done" : "fail");
        setTimeout(() => setState("idle"), 1800);
      }}
    >
      {state === "done" ? "Copied" : state === "fail" ? "Select and copy" : label}
    </Button>
  );
}

export function Code({ children, className = "" }: { children: string; className?: string }) {
  return <pre className={`m-0 overflow-x-auto rounded-[0.75rem] bg-[#0B1220] p-3.5 font-mono text-[0.7813rem] leading-[1.6] text-[#D8E1EE] ${className}`}>{children}</pre>;
}

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-[1.25rem] font-extrabold tracking-[-0.03em] ${className}`}>
      <svg width="24" height="24" viewBox="0 0 26 26" aria-hidden="true">
        <circle cx="13" cy="13" r="12" fill="var(--accent)" />
        <path d="M7.5 13.5l3.6 3.6 7.4-8" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Clearback
    </span>
  );
}

export function Spinner() {
  return <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent align-middle" aria-label="Loading" />;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="m-0 rounded-[0.625rem] bg-bad-soft px-3 py-2 text-[0.8125rem] text-bad">
      {children}
    </p>
  ) : null;
}
