"use client";

import type { IngestResultDTO, ProjectDTO } from "@hotfix/shared";
import { FlaskIcon, GlobeHemisphereWestIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Notice } from "@/components/app/primitives";
import { CodeBlock } from "@/components/common/code-block";
import { CopyButton } from "@/components/common/copy-button";
import { InlineArrow } from "@/components/common/inline-arrow";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { API_BASE, api } from "@/lib/api-client";

function useOrigin() {
  const [origin, setOrigin] = useState("http://localhost:3000");
  useEffect(() => setOrigin(window.location.origin), []);
  return origin;
}

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="space-y-2.5 text-sm text-muted-foreground">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-md bg-white/[0.06] font-mono text-[10px] text-muted-foreground">
            {i + 1}
          </span>
          <span className="leading-[22px]">{item}</span>
        </li>
      ))}
    </ol>
  );
}

function UrlField({ label, url }: { label: string; url: string }) {
  return (
    <div>
      <div className="mb-1.5 text-xs text-faint">{label}</div>
      <div className="flex items-center rounded-lg bg-surface shadow-[0_0_0_1px_rgb(255_255_255/0.05)]">
        <code className="min-w-0 flex-1 truncate px-3 py-2 font-mono text-[12.5px] text-foreground">
          {url}
        </code>
        <CopyButton value={url} label="Copy URL" />
      </div>
    </div>
  );
}

export function sendConnectSample(projectId: string) {
  return api.post<IngestResultDTO>(`/projects/${projectId}/sample`);
}

export function IngestSetup({ project }: { project: ProjectDTO }) {
  const origin = useOrigin();
  const base = `${origin}${API_BASE}/ingest/${project.ingestKey}`;
  const [sending, setSending] = useState(false);
  const [lastTest, setLastTest] = useState<IngestResultDTO | null>(null);
  const isLocal = /localhost|127\.0\.0\.1/.test(origin);

  async function sendTest() {
    setSending(true);
    try {
      const data = await sendConnectSample(project.id);
      setLastTest(data);
      if (data.accepted)
        toast.success(
          "Sample received. The pipeline usually ends with a diagnosis and no pull request.",
        );
      else toast.info("Project filters ignored the sample error.");
    } catch {
      toast.error("Couldn't send the test error");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 surface-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-[15px] font-medium">Send a test error</div>
          <p className="mt-1 text-sm text-muted-foreground">
            Fires a sample <code className="font-mono text-xs">TypeError</code> into this project to
            show the pipeline. It usually ends with a diagnosis and no pull request.
          </p>
          {lastTest?.incidents[0] && (
            <Link
              href={`/incidents/${lastTest.incidents[0].id}`}
              className="mt-2 inline-block font-mono text-xs text-mint hover:underline"
            >
              <InlineArrow /> open {lastTest.incidents[0].shortId}
            </Link>
          )}
        </div>
        <Button onClick={sendTest} disabled={sending} variant="outline">
          {sending ? <Spinner /> : <FlaskIcon />} Send test error
        </Button>
      </div>

      {isLocal && (
        <Notice icon={<GlobeHemisphereWestIcon />} title="You're on localhost.">
          Vercel and Sentry can't reach this URL, so deploy IncidentLens somewhere public (or use a
          tunnel) for those. The CLI, Docker pipe and HTTP sources work locally.
        </Notice>
      )}

      <Tabs defaultValue="vercel" className="surface-card">
        <TabsList variant="line" className="px-4">
          <TabsTrigger value="vercel">Vercel</TabsTrigger>
          <TabsTrigger value="sentry">Sentry</TabsTrigger>
          <TabsTrigger value="cli">CLI</TabsTrigger>
          <TabsTrigger value="docker">Docker</TabsTrigger>
          <TabsTrigger value="http">HTTP</TabsTrigger>
        </TabsList>

        <TabsContent value="vercel" className="space-y-5 p-5">
          <UrlField label="Log drain endpoint" url={`${base}/vercel`} />
          <Steps
            items={[
              <>
                In Vercel, open{" "}
                <b className="font-medium text-foreground">
                  Team Settings <InlineArrow /> Drains <InlineArrow /> Add Drain
                </b>{" "}
                and pick <b className="font-medium text-foreground">Logs</b>.
              </>,
              <>
                Select the project(s), sources <span className="font-mono text-xs">Functions</span>{" "}
                + <span className="font-mono text-xs">Edge</span>, and environment{" "}
                <span className="font-mono text-xs">Production</span>.
              </>,
              <>
                Paste the endpoint above as the URL, delivery format{" "}
                <span className="font-mono text-xs">JSON</span>.
              </>,
              <>
                If Vercel shows a verification token, paste it in this project's{" "}
                <b className="font-medium text-foreground">
                  Settings <InlineArrow /> Vercel verify token
                </b>{" "}
                and click verify. Add the signing secret there too.
              </>,
            ]}
          />
        </TabsContent>

        <TabsContent value="sentry" className="space-y-5 p-5">
          <UrlField label="Webhook URL" url={`${base}/sentry`} />
          <Steps
            items={[
              <>
                In Sentry, go to{" "}
                <b className="font-medium text-foreground">
                  Settings <InlineArrow /> Developer Settings <InlineArrow /> Custom Integrations{" "}
                  <InlineArrow /> Create New Integration <InlineArrow /> Internal
                </b>
                .
              </>,
              <>
                Paste the URL above as the{" "}
                <b className="font-medium text-foreground">Webhook URL</b> and enable{" "}
                <b className="font-medium text-foreground">Alert Rule Action</b>.
              </>,
              <>
                Grant <span className="font-mono text-xs">Issue & Event: Read</span>, subscribe to{" "}
                <span className="font-mono text-xs">issue</span> and{" "}
                <span className="font-mono text-xs">error</span>.
              </>,
              <>
                Create an alert rule that sends a notification via the integration. Copy the{" "}
                <b className="font-medium text-foreground">Client Secret</b> into project settings
                to verify signatures.
              </>,
            ]}
          />
        </TabsContent>

        <TabsContent value="cli" className="space-y-5 p-5">
          <p className="text-sm text-muted-foreground">
            Wrap any command. IncidentLens tails its output, catches stack traces and reports them. Add{" "}
            <code className="font-mono text-xs">--fix-with claude</code> or{" "}
            <code className="font-mono text-xs">codex</code> to let your local coding agent patch
            the crash in place.
          </p>
          <CodeBlock
            title="terminal"
            code={`npx hotfix-cli init --url ${origin} --key ${project.ingestKey}\n\n# then, in your app\nnpx hotfix-cli run -- npm run dev\nnpx hotfix-cli run --fix-with claude -- npm run dev`}
          />
        </TabsContent>

        <TabsContent value="docker" className="space-y-5 p-5">
          <p className="text-sm text-muted-foreground">
            Pipe any log stream: Docker, Kubernetes, systemd or a file.
          </p>
          <CodeBlock
            title="terminal"
            code={`docker logs -f my-api 2>&1 | npx hotfix-cli pipe --url ${origin} --key ${project.ingestKey}\nkubectl logs -f deploy/api | npx hotfix-cli pipe\njournalctl -fu api | npx hotfix-cli pipe`}
          />
        </TabsContent>

        <TabsContent value="http" className="space-y-5 p-5">
          <UrlField label="JSON events endpoint" url={`${base}/events`} />
          <CodeBlock
            title="curl"
            code={`curl -X POST ${base}/events \\\n  -H 'content-type: application/json' \\\n  -d '{"message":"Payment failed","stack":"Error: Payment failed\\n    at charge (src/billing.ts:88:11)","environment":"production"}'`}
          />
          <CodeBlock
            title="node"
            code={`process.on("uncaughtException", (err) => {\n  fetch("${base}/events", {\n    method: "POST",\n    headers: { "content-type": "application/json" },\n    body: JSON.stringify({ message: err.message, stack: err.stack, environment: process.env.NODE_ENV }),\n  });\n});`}
          />
          <UrlField label="Raw text logs endpoint" url={`${base}/text`} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
