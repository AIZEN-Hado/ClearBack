import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Button, Card, CopyButton, ErrorNote, Field, Input, Pill, Select, Spinner } from "../components/ui";
import { ago, dateText, errorText } from "../lib";
import { PageTitle, type Merchant } from "./AppShell";

type Role = "admin" | "finance" | "viewer";
const ROLES: { value: Role; label: string; can: string }[] = [
  { value: "admin", label: "Admin", can: "Offers, API keys, Razorpay, settings and team" },
  { value: "finance", label: "Finance", can: "See and export payments, retry payouts" },
  { value: "viewer", label: "Viewer", can: "See offers and payments, change nothing" },
];

export default function Team({ merchant }: { merchant: Merchant }) {
  const team = useQuery(api.team.list);
  const log = useQuery(api.team.activity);
  const invite = useAction(api.team.invite);
  const cancel = useMutation(api.team.cancelInvite);
  const setRole = useMutation(api.team.setRole);
  const remove = useMutation(api.team.remove);
  const [label, setLabel] = useState("");
  const [role, setInviteRole] = useState<Role>("finance");
  const [link, setLink] = useState<{ url: string; label: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const owner = merchant.role === "owner";
  const allowed = ROLES.filter((r) => owner || r.value !== "admin");
  const run = (p: Promise<unknown>) => { setErr(""); p.catch((e) => setErr(errorText(e))); };

  return (
    <>
      <PageTitle eyebrow="Team" title="Who can use this store" />
      <div className="grid items-start gap-4 lg:grid-cols-[1.2fr_.8fr]">
        <Card>
          <h2 className="m-0 text-[1.125rem] font-bold">Members</h2>
          {!team ? <div className="py-4"><Spinner /></div> : (
            <ul className="m-0 mt-2 divide-y divide-line p-0 [list-style:none]">
              {team.members.map((m) => {
                const editable = m.id && !m.you && (owner || m.role !== "admin");
                return (
                  <li key={m.id ?? "owner"} className="flex flex-wrap items-center gap-2 py-2.5 text-[0.875rem]">
                    <span className="mr-auto font-semibold">@{m.username}{m.you ? <span className="font-normal text-muted"> (you)</span> : null}</span>
                    {editable ? (
                      <>
                        <Select aria-label={`Role for ${m.username}`} className="!w-auto" value={m.role} onChange={(e) => run(setRole({ memberId: m.id!, role: e.target.value as Role }))}>
                          {allowed.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </Select>
                        {removing === m.id ? (
                          <><Button size="sm" variant="danger" onClick={() => { setRemoving(null); run(remove({ memberId: m.id! })); }}>Confirm</Button><Button size="sm" variant="ghost" onClick={() => setRemoving(null)}>Keep</Button></>
                        ) : <Button size="sm" variant="ghost" onClick={() => setRemoving(m.id)}>Remove</Button>}
                      </>
                    ) : <Pill tone={m.role === "owner" ? "info" : "plain"}>{m.role}</Pill>}
                  </li>
                );
              })}
              {team.invites.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 py-2.5 text-[0.875rem]">
                  <span className="mr-auto">{i.label} <span className="text-muted">· invited as {i.role}, link works till {dateText(i.expiresAt)}</span></span>
                  {owner || i.role !== "admin" ? <Button size="sm" variant="ghost" onClick={() => run(cancel({ inviteId: i.id }))}>Cancel</Button> : null}
                </li>
              ))}
            </ul>
          )}
          <ErrorNote>{err}</ErrorNote>
        </Card>
        <Card>
          <h2 className="m-0 text-[1.125rem] font-bold">Invite someone</h2>
          <form
            className="mt-3 grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setErr("");
              setBusy(true);
              try {
                const { token } = await invite({ label, role });
                setLink({ url: `${location.origin}/join#${token}`, label: label.trim() });
                setLabel("");
              } catch (x) {
                setErr(errorText(x));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label="Who is it for?" htmlFor="t_label"><Input id="t_label" value={label} onChange={(e) => setLabel(e.target.value)} required minLength={2} maxLength={60} placeholder="Priya, accounts" /></Field>
            <Field label="Role" htmlFor="t_role" hint={ROLES.find((r) => r.value === role)!.can}>
              <Select id="t_role" value={role} onChange={(e) => setInviteRole(e.target.value as Role)}>{allowed.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select>
            </Field>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? "Creating…" : "Create invite link"}</Button>
          </form>
          {link ? (
            <div className="mt-4 grid gap-2 rounded-[0.625rem] bg-paper p-3 text-[0.8125rem]">
              <span>Send this to <b>{link.label}</b>. It works once, for 7 days, and isn't shown again.</span>
              <code className="break-all font-mono">{link.url}</code>
              <div><CopyButton text={link.url} label="Copy link" /></div>
            </div>
          ) : null}
        </Card>
      </div>
      <Card className="mt-4">
        <h2 className="m-0 text-[1.125rem] font-bold">Activity</h2>
        <p className="mb-0 mt-1 text-[0.8125rem] text-muted">Every change to offers, keys, settings and people, latest 100.</p>
        {!log ? <div className="py-4"><Spinner /></div> : log.length === 0 ? <p className="mb-0 text-muted">Nothing yet.</p> : (
          <ul className="m-0 mt-2 divide-y divide-line p-0 text-[0.875rem] [list-style:none]">
            {log.map((l) => (
              <li key={l._id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2"><span className="font-semibold">@{l.who}</span><span className="mr-auto min-w-0 break-words">{l.summary}</span><time className="text-[0.75rem] text-muted" title={dateText(l._creationTime, true)}>{ago(l._creationTime)}</time></li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
