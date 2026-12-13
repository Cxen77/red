"use client";

import { GithubLogoIcon } from "@phosphor-icons/react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { LogoMark } from "@/components/common/logo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api-client";
import { HOSTED } from "@/lib/hosted";
import { useAuthConfig, useCreateGithubApp, useGithubSignIn } from "../hooks/use-auth";

const BTN =
  "l-press h-9 w-full gap-2 rounded-md text-[13.5px] font-medium shadow-none transition-[background-color,border-color,scale] duration-150";
/** The landing page's primary button. */
const PRIMARY = `${BTN} border-0 bg-[#ededed] text-[#0a0a0a] hover:bg-white`;
/** An outlined button, for a provider. */
const PROVIDER = `${BTN} border border-white/[0.1] bg-white/[0.04] text-[var(--l-text)] hover:bg-white/[0.07]`;

/** The card in the hero's glass frame: the logo, a centered title, and the form under it. */
function Card({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="w-full max-w-[352px] rounded-[18px] border border-white/[0.1] bg-white/[0.03] p-1.5 backdrop-blur-sm"
      style={{
        boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.08), 0 30px 60px -30px rgb(0 0 0 / 0.8)",
      }}
    >
      <div className="rounded-[13px] border border-white/[0.06] bg-[#111111] px-8 pt-9 pb-8">
        <div className="flex flex-col items-center text-center">
          <LogoMark className="size-8" />
          <h1 className="mt-5 text-[15px] font-medium tracking-[-0.01em]">{title}</h1>
          {subtitle && (
            <p className="mt-2 text-[13px] leading-5 text-pretty text-[var(--l-dim)]">{subtitle}</p>
          )}
        </div>
        <div className="mt-7">{children}</div>
      </div>
    </div>
  );
}

/** Short notes under the card, one line each. */
function Notes({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-6 flex flex-col items-center gap-1 text-center text-[13px] leading-5 text-[var(--l-faint)] sm:whitespace-nowrap">
      {children}
    </div>
  );
}

/** Readable text for the `?error=` codes Better Auth and the setup flow redirect with. */
function readableError(code: string): string {
  if (/sign-?ups? are closed|signup_disabled|unable_to_create_user|forbidden/i.test(code))
    return "Sign-ups are closed on this IncidentLens instance. Ask its owner to let you in.";
  if (/access_denied/i.test(code)) return "GitHub sign-in was cancelled.";
  return code.replace(/_/g, " ");
}

function skipLoginTo(next?: string | null) {
  document.cookie = "hotfix.test_bypass=1; path=/; SameSite=Lax";
  const target = next && next.startsWith("/") ? next : "/overview";
  window.location.href = target;
}

function SkipLoginButton({ next }: { next?: string | null }) {
  return (
    <Button
      type="button"
      variant="outline"
      className={`${BTN} border border-[#f97316]/40 bg-[#f97316]/10 text-[#fb923c] hover:bg-[#f97316]/20 hover:text-[#fed7aa]`}
      onClick={() => skipLoginTo(next)}
    >
      Skip login (Test Mode)
    </Button>
  );
}

export function LoginForm() {
  const params = useSearchParams();
  const config = useAuthConfig();
  const error = params.get("github_error") ?? params.get("error");
  const next = params.get("next");

  if (config.isPending)
    return (
      <Card title="Sign in to IncidentLens" subtitle="Checking authentication status…">
        <div className="grid gap-3">
          <div className="flex h-9 items-center justify-center">
            <Spinner />
          </div>
          <SkipLoginButton next={next} />
        </div>
      </Card>
    );
  if (config.data && !config.data.githubReady) return <SetupGithub error={error} next={next} />;

  return (
    <GithubSignIn
      next={next}
      justSetUp={params.get("github") === "ready"}
      error={error}
    />
  );
}

function GithubSignIn({
  next,
  justSetUp,
  error,
}: {
  next: string | null;
  justSetUp: boolean;
  error: string | null;
}) {
  const signIn = useGithubSignIn(next);
  return (
    <>
      <Card
        title={justSetUp ? "One more step" : "Sign in to IncidentLens"}
        subtitle={
          justSetUp
            ? "Your GitHub App is ready. Sign in to become this instance's owner."
            : undefined
        }
      >
        <div className="grid gap-3">
          {(error || signIn.isError) && (
            <Alert variant="destructive">
              <AlertDescription>
                {signIn.isError ? errorMessage(signIn.error) : readableError(error ?? "")}
              </AlertDescription>
            </Alert>
          )}
          <Button
            type="button"
            className={PROVIDER}
            disabled={signIn.isPending}
            onClick={() => signIn.mutate()}
          >
            {signIn.isPending ? <Spinner /> : <GithubLogoIcon weight="fill" />} Continue with GitHub
          </Button>
          <SkipLoginButton next={next} />
        </div>
      </Card>
      <Notes>
        <p>IncidentLens uses your GitHub account. No passwords.</p>
        <p>It only sees the repositories you install it on.</p>
        {HOSTED && (
          <p>
            By signing in you agree to the{" "}
            <a href="/terms" className="underline underline-offset-2">
              terms
            </a>{" "}
            and{" "}
            <a href="/privacy" className="underline underline-offset-2">
              privacy policy
            </a>
            .
          </p>
        )}
      </Notes>
    </>
  );
}

function SetupGithub({ error, next }: { error: string | null; next?: string | null }) {
  const create = useCreateGithubApp();
  const [org, setOrg] = useState("");
  return (
    <>
      <Card
        title="Set up IncidentLens"
        subtitle="Create a GitHub App for this instance. It signs you in and opens pull requests on the repositories you pick."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate(org.trim());
          }}
        >
          <FieldGroup>
            {(error || create.isError) && (
              <Alert variant="destructive">
                <AlertDescription>
                  {create.isError ? errorMessage(create.error) : readableError(error ?? "")}
                </AlertDescription>
              </Alert>
            )}
            <Field>
              <FieldLabel htmlFor="org">GitHub organization (optional)</FieldLabel>
              <Input
                id="org"
                className="h-9"
                placeholder="Leave empty for your account"
                value={org}
                onChange={(e) => setOrg(e.target.value)}
              />
            </Field>
            <Button type="submit" className={PRIMARY} disabled={create.isPending}>
              {create.isPending ? <Spinner /> : <GithubLogoIcon weight="fill" />} Create GitHub App
            </Button>
            <SkipLoginButton next={next} />
          </FieldGroup>
        </form>
      </Card>
      <Notes>
        <p>GitHub opens a confirmation page. Keep the name, then click Create.</p>
      </Notes>
    </>
  );
}
