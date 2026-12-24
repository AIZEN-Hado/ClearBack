import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useConvexAuth } from "convex/react";
import {
  useSignInWithUsernamePasskey,
  type SignInWithUsernamePasskeyResult,
  type UsernamePasskeyAutofillError,
} from "@convex-dev/auth/methods/username-passkey/react";
import { INVITE_KEY } from "./invite";
import { api } from "../../convex/_generated/api";
import { SiteHeader } from "../components/SiteHeader";
import { Button, Card, ErrorNote, Field, Input, Spinner } from "../components/ui";

export default function SignIn() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  if (isLoading) return <div className="grid min-h-[60vh] place-items-center"><Spinner /></div>;
  if (isAuthenticated) return <Navigate to={sessionStorage.getItem(INVITE_KEY) ? "/join" : "/app"} replace />;
  return <SignInForm />;
}

function SignInForm() {
  const { signIn, pending, autofill } = useSignInWithUsernamePasskey(api.auth);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { lastError } = autofill;
  useEffect(() => {
    if (lastError !== null) setError(errorMessage(lastError));
  }, [lastError]);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto grid max-w-[27.5rem] gap-4 px-[var(--gutter)] py-12">
        <div>
          <h1 className="m-0 text-[2rem] font-extrabold">Sign in or create an account</h1>
          <p className="mb-0 mt-2 text-muted">Clearback uses passkeys: your fingerprint, face or device PIN. There's no password to leak.</p>
        </div>
        <Card>
          <form
            className="grid gap-3.5"
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              const result = await signIn({ username: username.trim() });
              if (result.status === "complete") return;
              setError(errorMessage(result.userError));
            }}
          >
            <Field label="Username" htmlFor="username" hint="A new username creates your account. An existing one asks for its passkey.">
              <Input id="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username webauthn" required minLength={3} disabled={pending} placeholder="e.g. kettle-and-kiln" />
            </Field>
            <ErrorNote>{error}</ErrorNote>
            <Button type="submit" variant="primary" disabled={pending || username.trim().length < 3}>
              {pending ? "Waiting for your passkey…" : "Continue with a passkey"}
            </Button>
          </form>
        </Card>
      </main>
    </>
  );
}

function errorMessage(
  userError: Extract<SignInWithUsernamePasskeyResult, { status: "error" }>["userError"] | UsernamePasskeyAutofillError,
): string | null {
  switch (userError.error) {
    case "ALREADY_PENDING":
      return null;
    case "USERNAME_TOO_SHORT":
      return `The username must be at least ${userError.minimumLength} characters.`;
    case "USERNAME_TOO_LONG":
      return `The username must be at most ${userError.maximumLength} characters.`;
    case "USERNAME_HAS_SURROUNDING_WHITESPACE":
      return "The username can't start or end with a space.";
    case "USERNAME_HAS_INVALID_CHARACTERS":
      return "The username contains characters that aren't allowed.";
    case "USERNAME_TAKEN":
      return "That username was just taken. Try another one.";
    case "CHALLENGE_EXPIRED":
      return "That took too long. Please try again.";
    case "UNKNOWN_CREDENTIAL":
      return "This passkey isn't registered here.";
    case "PROTOCOL_ERROR":
      return "This passkey request couldn't be verified. Please try again.";
    case "PASSKEY_ALREADY_REGISTERED":
      return "This device already has a passkey for Clearback. Sign in with it instead.";
    case "CEREMONY_ABORTED":
      return "Sign-in was cancelled. Please try again.";
    case "WEBAUTHN_UNSUPPORTED":
      return "This browser doesn't support passkeys. Try Chrome, Safari or Edge.";
    case "OTHER_ERROR":
      console.error("Sign-in failed:", userError.cause);
      return "Something went wrong. Please try again.";
    default:
      userError satisfies never;
      return `Unknown error: ${JSON.stringify(userError)}`;
  }
}
