import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useAction, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { Link, Navigate, NavLink, Route, Routes } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { Button, Card, CopyButton, ErrorNote, Field, Input, Logo, Spinner } from "../components/ui";
import { errorText } from "../lib";
import Overview from "./Overview";
import Offers from "./Offers";
import Payments from "./Payments";
import TestCheckout from "./TestCheckout";
import Developers from "./Developers";
import Settings from "./Settings";
import Team from "./Team";
import { can, type Permission } from "../../convex/lib/roles";

export type Merchant = NonNullable<ReturnType<typeof useMerchant>>;
export function useMerchant() {
  return useQuery(api.merchants.current);
}

export default function AppShell() {
  return (
    <>
      <AuthLoading><Center><Spinner /></Center></AuthLoading>
      <Unauthenticated><Navigate to="/signin" replace /></Unauthenticated>
      <Authenticated><Gate /></Authenticated>
    </>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="grid min-h-[70vh] place-items-center">{children}</div>;
}

function Gate() {
  const m = useMerchant();
  const [newSecret, setNewSecret] = useState<string | null>(null);
  if (m === undefined) return <Center><Spinner /></Center>;
  if (m === null) return <Onboard onDone={setNewSecret} />;
  return (
    <Layout merchant={m}>
      {newSecret ? <SecretOnce secret={newSecret} onClose={() => setNewSecret(null)} /> : null}
      <Routes>
        <Route index element={<Overview merchant={m} />} />
        <Route path="offers" element={<Offers merchant={m} />} />
        <Route path="payments" element={<Payments merchant={m} />} />
        {can(m.role, "test") ? <Route path="test" element={<TestCheckout merchant={m} />} /> : null}
        {can(m.role, "team") ? <Route path="team" element={<Team merchant={m} />} /> : null}
        {can(m.role, "developers") ? <Route path="developers" element={<Developers merchant={m} onSecret={setNewSecret} />} /> : null}
        {can(m.role, "settings") ? <Route path="settings" element={<Settings merchant={m} />} /> : null}
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </Layout>
  );
}

const NAV: { to: string; label: string; end?: boolean; needs: Permission }[] = [
  { to: "/app", label: "Overview", end: true, needs: "view" },
  { to: "/app/offers", label: "Offers", needs: "view" },
  { to: "/app/payments", label: "Payments", needs: "view" },
  { to: "/app/test", label: "Test checkout", needs: "test" },
  { to: "/app/team", label: "Team", needs: "team" },
  { to: "/app/developers", label: "Developers", needs: "developers" },
  { to: "/app/settings", label: "Settings", needs: "settings" },
];

function Layout({ merchant, children }: { merchant: Merchant; children: React.ReactNode }) {
  const viewer = useQuery(api.users.viewer);
  const { signOut } = useAuthActions();
  const link = ({ isActive }: { isActive: boolean }) =>
    `whitespace-nowrap rounded-[0.5625rem] px-3 py-2 text-[0.875rem] font-semibold no-underline ${isActive ? "bg-ink text-paper" : "text-muted hover:text-ink"}`;
  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-[var(--wrap)] flex-wrap items-center gap-x-4 gap-y-2 px-[var(--gutter)] py-2.5">
          <Link to="/" className="text-ink no-underline"><Logo /></Link>
          <span className="truncate text-[0.875rem] text-muted">{merchant.name}</span>
          <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${merchant.razorpay ? (merchant.razorpay.mode === "live" ? "bg-good-soft text-good" : "bg-warn-soft text-warn") : "bg-paper text-muted ring-1 ring-line"}`}>
            {merchant.razorpay ? `Razorpay ${merchant.razorpay.mode}` : "Sandbox only"}
          </span>
          <div className="ml-auto flex items-center gap-2 text-[0.8125rem] text-muted">
            {viewer?.username ? <span className="hidden sm:inline">@{viewer.username}{merchant.role === "owner" ? "" : ` · ${merchant.role}`}</span> : null}
            <Button size="sm" variant="ghost" onClick={() => void signOut()}>Sign out</Button>
          </div>
          <nav className="-mx-1 flex w-full gap-1 overflow-x-auto pb-0.5" aria-label="Dashboard">
            {NAV.filter((n) => can(merchant.role, n.needs)).map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={link}>{n.label}</NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[var(--wrap)] px-[var(--gutter)] pb-16 pt-6">{children}</main>
    </div>
  );
}

function Onboard({ onDone }: { onDone: (secret: string) => void }) {
  const onboard = useAction(api.merchants.onboard);
  const { signOut } = useAuthActions();
  const [name, setName] = useState("");
  const [aov, setAov] = useState("900");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="mx-auto grid max-w-[30rem] gap-4 px-[var(--gutter)] py-12">
      <Logo />
      <div>
        <h1 className="m-0 text-[1.875rem] font-extrabold">Set up your store</h1>
        <p className="mb-0 mt-2 text-muted">We'll create your API keys and three example offers (paused) so you can try everything in the sandbox straight away.</p>
      </div>
      <Card>
        <form
          className="grid gap-3.5"
          onSubmit={async (e) => {
            e.preventDefault();
            setErr("");
            setBusy(true);
            try {
              const { secretKey } = await onboard({ name, aovRupees: Number(aov) });
              onDone(secretKey);
            } catch (x) {
              setErr(errorText(x));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Business name" htmlFor="bn"><Input id="bn" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} placeholder="Kettle & Kiln Coffee" /></Field>
          <Field label="Average order value (₹)" htmlFor="aov" hint="Used to check whether your offers' headlines match what shoppers really get."><Input id="aov" type="number" min={10} value={aov} onChange={(e) => setAov(e.target.value)} required /></Field>
          <ErrorNote>{err}</ErrorNote>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Creating…" : "Create store"}</Button>
        </form>
      </Card>
      <Button variant="ghost" size="sm" onClick={() => void signOut()}>Sign out</Button>
    </main>
  );
}

function SecretOnce({ secret, onClose }: { secret: string; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="sk-title" className="fixed inset-0 z-50 grid place-items-center bg-[rgba(5,10,18,.55)] p-4">
      <div className="grid w-full max-w-[32.5rem] gap-3 rounded-[1rem] border border-line bg-surface p-5">
        <h2 id="sk-title" className="m-0 text-[1.375rem] font-bold">Your secret API key</h2>
        <p className="m-0 text-[0.875rem] text-muted">Copy it now and store it on your server. It's shown only once. Never put it in browser code.</p>
        <code className="block break-all rounded-[0.625rem] bg-paper p-3 font-mono text-[0.8125rem]">{secret}</code>
        <div className="flex gap-2"><CopyButton text={secret} label="Copy key" /><Button variant="primary" onClick={onClose}>I've saved it</Button></div>
      </div>
    </div>
  );
}

export function PageTitle({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow ? <div className="font-mono text-[0.75rem] font-semibold uppercase tracking-[0.08em] text-muted">{eyebrow}</div> : null}
        <h1 className="m-0 mt-1 text-[clamp(1.625rem,3.4vw,2rem)] font-extrabold">{title}</h1>
      </div>
      {children}
    </div>
  );
}

export { ErrorNote };
