import { useEffect, useState } from "react";
import { useAction, useConvexAuth, useQuery } from "convex/react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { SiteHeader } from "../components/SiteHeader";
import { Button, Card, ErrorNote, LinkButton, Spinner } from "../components/ui";
import { errorText } from "../lib";
import { INVITE_KEY } from "./invite";

async function sha256(s: string) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The invite token is in the URL's # part, which browsers never send to a server. */
export default function Join() {
  const [token] = useState(() => location.hash.slice(1) || sessionStorage.getItem(INVITE_KEY) || "");
  const [hash, setHash] = useState<string | null>(null);
  const { isAuthenticated, isLoading } = useConvexAuth();
  const invite = useQuery(api.team.peekInvite, hash ? { tokenHash: hash } : "skip");
  const accept = useAction(api.team.accept);
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (token) sessionStorage.setItem(INVITE_KEY, token);
    void sha256(token).then(setHash);
  }, [token]);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-[27.5rem] px-[var(--gutter)] py-12">
        {isLoading || invite === undefined ? <Spinner /> : invite === null ? (
          <Card><h1 className="m-0 text-[1.5rem] font-bold">This invite doesn't work</h1><p className="mb-0 text-muted">It has expired or was already used. Ask for a new one, or <Link to="/app" onClick={() => sessionStorage.removeItem(INVITE_KEY)}>go to your dashboard</Link>.</p></Card>
        ) : (
          <Card className="grid gap-4">
            <h1 className="m-0 text-[1.75rem] font-extrabold">Join {invite.store}</h1>
            <p className="m-0 text-muted">You've been invited to this store on Clearback as {invite.role === "admin" ? "an admin" : invite.role === "finance" ? "a finance member" : "a viewer"}.</p>
            {isAuthenticated ? (
              <Button
                variant="primary"
                disabled={busy}
                onClick={async () => {
                  setErr("");
                  setBusy(true);
                  try {
                    await accept({ token });
                    sessionStorage.removeItem(INVITE_KEY);
                    nav("/app", { replace: true });
                  } catch (e) {
                    setErr(errorText(e));
                    setBusy(false);
                  }
                }}
              >
                {busy ? "Joining…" : `Join ${invite.store}`}
              </Button>
            ) : <LinkButton to="/signin" variant="primary">Sign in or create an account</LinkButton>}
            <ErrorNote>{err}</ErrorNote>
          </Card>
        )}
      </main>
    </>
  );
}
