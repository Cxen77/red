import { InlineArrow } from "@/components/common/inline-arrow";
import { A, Code, H2, H3, Note, Table } from "../components/prose";

export function Models() {
  return (
    <>
      <p>
        One model serves the whole workspace: diagnoses, patches, CI repairs and the incident chat.
        Set it in{" "}
        <strong>
          Settings <InlineArrow /> AI provider
        </strong>
        . The key is encrypted with your <code>ENCRYPTION_KEY</code> before it's stored, and only a
        short preview is ever shown again.
      </p>

      <H2 id="providers">Providers</H2>
      <Table>
        <thead>
          <tr>
            <th>Provider</th>
            <th>Default model</th>
            <th>Key</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Anthropic</td>
            <td>
              <code>claude-opus-5-5</code>
            </td>
            <td>console.anthropic.com</td>
          </tr>
          <tr>
            <td>OpenAI</td>
            <td>
              <code>gpt-5.1</code>
            </td>
            <td>platform.openai.com</td>
          </tr>
          <tr>
            <td>OpenRouter</td>
            <td>
              <code>anthropic/claude-opus-5-5</code>
            </td>
            <td>openrouter.ai. Any model OpenRouter serves can be picked.</td>
          </tr>
          <tr>
            <td>OpenAI-compatible</td>
            <td>
              <code>qwen3-coder</code>
            </td>
            <td>Only if your server asks for one</td>
          </tr>
        </tbody>
      </Table>
      <p>
        Bigger models find subtler bugs; smaller ones cost less per incident. IncidentLens sends the model
        only what it needs for one incident (see{" "}
        <A href="/docs/diagnosis#what-the-model-sees">What the model sees</A>), and a noisy bug is
        diagnosed once, not once per event.
      </p>

      <H2 id="local-models">Local models</H2>
      <p>
        Choose <strong>OpenAI-compatible</strong> to use Ollama, LM Studio, vLLM or any server with
        the OpenAI chat API. With a <A href="/docs/sandbox#docker">Docker sandbox</A> too, your code
        never leaves your machines.
      </p>
      <Table>
        <thead>
          <tr>
            <th>Server</th>
            <th>Server URL</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Ollama</td>
            <td>
              <code>http://localhost:11434/v1</code>
            </td>
          </tr>
          <tr>
            <td>LM Studio</td>
            <td>
              <code>http://localhost:1234/v1</code>
            </td>
          </tr>
        </tbody>
      </Table>
      <Note>
        Inside Docker Compose, <code>localhost</code> is the container itself. Use{" "}
        <code>http://host.docker.internal:11434/v1</code> to reach Ollama on the host; the API and
        worker containers are set up to resolve that name.
      </Note>
    </>
  );
}

export function Notifications() {
  return (
    <>
      <p>
        Add channels in{" "}
        <strong>
          Settings <InlineArrow /> Notifications
        </strong>
        . Each one gets every message for the workspace, and has a button to send a test. A failed
        delivery is retried for that channel only.
      </p>

      <H2 id="messages">Messages</H2>
      <Table>
        <thead>
          <tr>
            <th>Message</th>
            <th>When</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>New error</td>
            <td>An incident opens</td>
          </tr>
          <tr>
            <td>Regression</td>
            <td>A resolved incident gets a new event</td>
          </tr>
          <tr>
            <td>Root cause found</td>
            <td>A diagnosis finished</td>
          </tr>
          <tr>
            <td>Fix ready to merge</td>
            <td>A verified fix passed CI. Carries the diff and the Merge button.</td>
          </tr>
          <tr>
            <td>Fix merged, recovery unconfirmed</td>
            <td>The pull request was merged. Buttons on earlier messages are removed.</td>
          </tr>
          <tr>
            <td>Recovery confirmed</td>
            <td>A release with the fix ran clean</td>
          </tr>
          <tr>
            <td>The fix didn't hold</td>
            <td>The error came back on a release with the fix</td>
          </tr>
          <tr>
            <td>Couldn't auto-fix</td>
            <td>No safe code fix: the message lists steps for a person</td>
          </tr>
          <tr>
            <td>Needs you</td>
            <td>IncidentLens stopped: why, what it checked, and what to look at next</td>
          </tr>
        </tbody>
      </Table>

      <H2 id="telegram">Telegram</H2>
      <p>
        Messages with buttons for the next step: <strong>Open PR</strong> for a ready fix,{" "}
        <strong>Merge</strong> and <strong>Dismiss</strong> for an open PR, and{" "}
        <strong>Resolve</strong> for an incident without a fix. IncidentLens polls Telegram, so the
        buttons work even on localhost.
      </p>
      <ol>
        <li>
          Message <A href="https://t.me/BotFather">@BotFather</A>, send <code>/newbot</code>, and
          paste the token it gives you.
        </li>
        <li>
          Send <code>/start</code> to your new bot, or add it to a group and say hi there.
        </li>
        <li>
          Click <strong>Find my chat</strong> and pick the chat.
        </li>
      </ol>
      <p>
        In a private chat only you can tap the buttons. In a group, pick who may approve fixes;
        anyone else who taps gets <em>not allowed</em>.
      </p>

      <H2 id="slack">Slack</H2>
      <H3 id="slack-app">With buttons: a Slack app</H3>
      <ol>
        <li>
          Click <strong>Create the Slack app</strong>. It opens Slack with the app already
          described: a bot that can post, with buttons that call back into IncidentLens.
        </li>
        <li>
          Install it to your workspace, then invite it to the channel with{" "}
          <code>/invite @Hotfix</code>.
        </li>
        <li>
          Paste the <strong>Bot User OAuth Token</strong> (OAuth &amp; Permissions) and the{" "}
          <strong>Signing secret</strong> (Basic Information), and the channel ID (the channel's
          name <InlineArrow /> About, at the bottom).
        </li>
        <li>List the Slack member IDs allowed to approve fixes (at least one).</li>
      </ol>
      <p>
        Every button click is checked against the signing secret and the allowlist. Slack has to
        reach your instance over HTTPS for the buttons to work.
      </p>
      <H3 id="slack-webhook">Without buttons: an incoming webhook</H3>
      <p>
        Add an incoming webhook in Slack and paste its URL. Messages then carry signed links instead
        of buttons.
      </p>

      <H2 id="discord">Discord</H2>
      <p>
        Create a webhook in the channel's <strong>Integrations</strong> settings and paste its URL.
        Messages arrive as embeds, with signed links for the actions.
      </p>

      <H2 id="pagerduty">PagerDuty</H2>
      <p>
        Add an Events API v2 integration to a PagerDuty service and paste its 32-character
        integration key. New errors, regressions and stopped fixes page on-call; one incident stays
        one page as it moves along. The page resolves when recovery is confirmed, or when someone
        closes the incident.
      </p>

      <H2 id="signed-links">Signed links</H2>
      <p>
        Where a channel can't call IncidentLens back, actions are links signed with your{" "}
        <code>SESSION_SECRET</code>. They expire after 7 days and open a confirm page, so a link
        preview or a stray click never merges anything.
      </p>

      <H2 id="webhook">Webhook</H2>
      <p>
        IncidentLens POSTs each message as JSON to your URL. Any non-2xx response counts as a failure and
        is retried.
      </p>
      <Code lang="json" title="webhook body">{`
{
  "event": "incident.pr_opened",
  "title": "Checkout fails on an empty cart",
  "heading": "Fix ready to merge",
  "subtitle": "acme-shop · production",
  "sections": [
    { "label": "Root cause", "text": "calcTotal() calls reduce() with no initial value" }
  ],
  "footer": "Verified: failed 3/3 before, passed 3/3 after · CI passed",
  "diff": "--- a/src/lib/cart.ts\\n+++ b/src/lib/cart.ts\\n...",
  "links": {
    "incident": "https://hotfix.example.com/incidents/...",
    "pr": "https://github.com/acme/shop/pull/138",
    "actions": [{ "label": "Merge", "url": "https://hotfix.example.com/a/..." }]
  },
  "incident": {
    "id": "...",
    "shortId": "HF-012",
    "status": "open",
    "stage": "pr_open",
    "severity": "high",
    "occurrences": 58,
    "project": "acme-shop"
  },
  "sentAt": "2026-12-04T06:41:00.000Z"
}
`}</Code>
      <p>
        <code>event</code> is <code>incident.</code> plus one of <code>new</code>,{" "}
        <code>regressed</code>, <code>diagnosed</code>, <code>pr_opened</code>, <code>merged</code>,{" "}
        <code>verified</code>, <code>recurred</code>, <code>failed</code>, <code>handoff</code> or{" "}
        <code>test</code>.
      </p>

      <H3 id="verify-the-signature">Verify the signature</H3>
      <p>
        With a signing secret set, each request carries{" "}
        <code>X-Hotfix-Signature: sha256=&lt;hex&gt;</code>, an HMAC-SHA256 of the raw body. Compute
        it over the bytes you received, before parsing them:
      </p>
      <Code lang="js" title="verify.js">{`
import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(rawBody, header, secret) {
  const digest = createHmac("sha256", secret).update(rawBody).digest("hex");
  const expected = "sha256=" + digest;
  const a = Buffer.from(expected);
  const b = Buffer.from(header ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}
`}</Code>
    </>
  );
}

export function Sandbox() {
  return (
    <>
      <p>
        The sandbox is where IncidentLens <A href="/docs/fixes#proof">proves a fix</A>, and where it runs
        your checks for repositories without CI. Without one, fixes stay unverified and no pull
        request opens on its own.
      </p>

      <H2 id="e2b">E2B</H2>
      <p>
        The default. Each run gets a fresh <A href="https://e2b.dev">E2B</A> micro-VM. Add your E2B
        API key in{" "}
        <strong>
          Settings <InlineArrow /> GitHub &amp; sandbox
        </strong>
        ; E2B bills you for the time it runs.
      </p>

      <H2 id="docker">Docker</H2>
      <p>
        Runs each check in a throwaway container on your own machine instead. In <code>.env</code>:
      </p>
      <Code lang="env" title=".env">{`
SANDBOX_RUNNER=docker
SANDBOX_DOCKER_IMAGE=node:22-bookworm
DOCKER_GID=999   # stat -c %g /var/run/docker.sock
`}</Code>
      <p>
        With Docker Compose, start the stack with the sandbox file too. It gives the worker (and
        only the worker) the host's Docker socket:
      </p>
      <Code lang="bash">{`
docker compose -f docker-compose.yml -f docker-compose.sandbox.yml up -d
`}</Code>
      <p>
        Access to the Docker socket is equivalent to root on the host, which is why it's a separate
        file you opt into. If the worker can't reach Docker, it logs an error when it starts. When
        you <A href="#running-from-source">run from source</A>, the worker uses your own{" "}
        <code>docker</code> command. The image needs <code>sh</code> and <code>tar</code>, plus
        whatever your commands use. Each container runs as an unprivileged user with no capabilities
        and limited memory, CPU and processes.
      </p>

      <H2 id="commands">Commands</H2>
      <p>
        Set them per project under{" "}
        <strong>
          Settings <InlineArrow /> Sandbox
        </strong>
        . The model never writes or changes them; what it writes (the patch and the test) only runs
        inside them.
      </p>
      <Table>
        <thead>
          <tr>
            <th>Command</th>
            <th>Example</th>
            <th>Network</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Install</td>
            <td>
              <code>bun install --frozen-lockfile</code>
            </td>
            <td>On</td>
          </tr>
          <tr>
            <td>Typecheck or build</td>
            <td>
              <code>bunx tsc --noEmit</code>
            </td>
            <td>Off</td>
          </tr>
          <tr>
            <td>Tests</td>
            <td>
              <code>bun test {"{files}"}</code>
            </td>
            <td>Off</td>
          </tr>
        </tbody>
      </Table>
      <p>
        In the test command, <code>{"{files}"}</code> becomes the changed files, quoted, so a run
        only takes as long as the tests that matter. Commands run with <code>CI=true</code>.
      </p>

      <H2 id="what-it-gets">What the sandbox gets</H2>
      <ul>
        <li>Your repository at one commit, as an archive</li>
        <li>The patch and the regression test, written over it</li>
        <li>
          Network access during install only. Outbound traffic is cut before the build and tests.
        </li>
        <li>No IncidentLens secrets, tokens or environment variables</li>
      </ul>
      <p>A whole run has 5 minutes. The sandbox is destroyed afterwards, whatever happened.</p>

      <H2 id="running-from-source">Running from source</H2>
      <p>To work on IncidentLens itself, you need Bun 1.4+ and Docker for Postgres:</p>
      <Code>{`
bun install
cp .env.example .env    # then set ENCRYPTION_KEY and SESSION_SECRET
docker compose -f docker-compose.dev.yml up -d    # Postgres on :5434
bun run db:migrate
bun run dev    # web on :3000, API on :4000
`}</Code>
    </>
  );
}

export function ProjectSettings() {
  return (
    <>
      <p>
        Each project's <strong>Settings</strong> tab. Workspace-wide settings (the model, GitHub,
        the sandbox key and notifications) live under <strong>Settings</strong> in the sidebar.
      </p>

      <H2 id="automation">Automation</H2>
      <Table>
        <thead>
          <tr>
            <th>Setting</th>
            <th>Default</th>
            <th>What it does</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Auto-analyze new incidents</td>
            <td>On</td>
            <td>Diagnose as soon as an incident opens. Off: click Re-analyze.</td>
          </tr>
          <tr>
            <td>Open pull requests automatically</td>
            <td>On</td>
            <td>Open a PR for a verified fix. Off: click Open pull request.</td>
          </tr>
          <tr>
            <td>Require passing CI before merge</td>
            <td>On</td>
            <td>Offer Merge only after CI passed. Off: Merge without CI results.</td>
          </tr>
          <tr>
            <td>Open as draft</td>
            <td>Off</td>
            <td>Open PRs as drafts; Merge marks them ready first.</td>
          </tr>
        </tbody>
      </Table>

      <H2 id="alerts">Alerts</H2>
      <p>
        <strong>Alert sensitivity</strong> (Low, Normal or High) and <strong>Muted routes</strong>.
        See <A href="/docs/route-alerts">Route alerts</A>.
      </p>

      <H2 id="repository">Repository</H2>
      <ul>
        <li>
          <strong>Owner</strong> and <strong>Repository</strong>: where IncidentLens reads code and opens
          pull requests. The GitHub App must be installed on it.
        </li>
        <li>
          <strong>Base branch</strong>: what pull requests target, and what IncidentLens reproduces on
          when it doesn't know the release.
        </li>
        <li>
          <strong>App root</strong>: in a monorepo, the folder the app lives in (such as{" "}
          <code>apps/web</code>), so stack trace paths map to repository files.
        </li>
      </ul>

      <H2 id="filters">Filters</H2>
      <p>
        <strong>Environments</strong> and <strong>Ignore patterns</strong>. See{" "}
        <A href="/docs/incidents#filters">What's filtered out</A>.
      </p>

      <H2 id="sandbox">Sandbox</H2>
      <p>
        The install, build and test commands. See <A href="/docs/sandbox#commands">Sandbox</A>.
      </p>

      <H2 id="webhook-security">Webhook security</H2>
      <p>
        The Vercel verify token, the Vercel drain secret and the Sentry client secret. See{" "}
        <A href="/docs/vercel#verify-and-sign">Vercel</A> and{" "}
        <A href="/docs/sentry#verify-signatures">Sentry</A>.
      </p>

      <H2 id="danger-zone">Danger zone</H2>
      <p>
        <strong>Rotate the ingest key</strong> if it leaked. The old key stops working at once, so
        update your drains, webhooks and <code>.hotfixrc</code> files.{" "}
        <strong>Delete the project</strong> removes it with all its incidents.
      </p>
    </>
  );
}

const ENV: [string, string, React.ReactNode][] = [
  [
    "ENCRYPTION_KEY",
    "",
    "Required, 32+ characters. Encrypts model keys, GitHub App credentials and chat tokens.",
  ],
  ["SESSION_SECRET", "", "Required, 32+ characters. Signs sessions and action links."],
  ["DATABASE_URL", "", "Postgres connection string. Set by Compose."],
  [
    "APP_URL",
    "http://localhost:3000",
    "The public address, used in links, PRs and GitHub callbacks.",
  ],
  ["ALLOW_SIGNUP", "false", "Let other GitHub users sign up. Each gets their own workspace."],
  [
    "TRUST_PROXY",
    "false",
    <>
      Set to <code>1</code> behind a reverse proxy that overwrites <code>X-Forwarded-For</code>.
    </>,
  ],
  [
    "RUN_WORKER_IN_PROCESS",
    "true",
    "Run jobs inside the API process. Compose sets false and runs a worker.",
  ],
  ["WORKER_CONCURRENCY", "2", "Jobs at once per worker, 1 to 16."],
  [
    "HOTFIX_TELEMETRY_DISABLED",
    "",
    <>
      <code>1</code> turns off the{" "}
      <A href="/docs/security#telemetry">anonymous daily usage stats</A>.{" "}
      <code>DO_NOT_TRACK=1</code> works too.
    </>,
  ],
  [
    "FIX_GRACE_MINUTES",
    "10",
    "Errors without a release this soon after the fix went live don't count.",
  ],
  ["FIX_VERIFY_MINUTES", "60", "How long a fixed route must stay clean to confirm recovery."],
  [
    "FIX_VERIFY_MIN_REQUESTS",
    "10",
    "Requests the route needs in that time for quiet to count. Unused if the project sends no request metrics.",
  ],
  [
    "FIX_VERIFY_MAX_WAIT_HOURS",
    "72",
    "How long to wait for that traffic before leaving it to a person.",
  ],
  [
    "SANDBOX_RUNNER",
    "e2b",
    <>
      <code>e2b</code> or <code>docker</code>. See <A href="/docs/sandbox">Sandbox</A>.
    </>,
  ],
  ["SANDBOX_DOCKER_IMAGE", "node:22-bookworm", "The image for the Docker sandbox."],
  [
    "DOCKER_GID",
    "",
    <>
      Compose with <code>docker-compose.sandbox.yml</code> only: the group that owns{" "}
      <code>/var/run/docker.sock</code> on the host.
    </>,
  ],
  [
    "GITHUB_APP_ID",
    "",
    <>
      With <code>GITHUB_APP_SLUG</code>, <code>GITHUB_APP_PRIVATE_KEY</code>,{" "}
      <code>GITHUB_CLIENT_ID</code> and <code>GITHUB_CLIENT_SECRET</code>: use an existing GitHub
      App instead of creating one from the sign-in page.
    </>,
  ],
  ["API_PORT", "4000", "The API's port."],
  [
    "API_INTERNAL_URL",
    "http://localhost:4000",
    "Where the web app sends /api/*. Set at build time.",
  ],
  ["LOG_LEVEL", "info", "debug, info, warn or error."],
  ["WEB_PORT", "3000", "Compose only: the published port of the web app."],
  ["POSTGRES_PASSWORD", "hotfix", "Compose only: the database password."],
];

export function EnvironmentVariables() {
  return (
    <>
      <p>
        Most settings live in the dashboard. These configure the server; with Docker Compose, put
        them in <code>.env</code> next to <code>docker-compose.yml</code>.
      </p>
      <Table>
        <thead>
          <tr>
            <th>Variable</th>
            <th>Default</th>
            <th>What it does</th>
          </tr>
        </thead>
        <tbody>
          {ENV.map(([name, def, what]) => (
            <tr key={name}>
              <td>
                <code>{name}</code>
              </td>
              <td>{def ? <code>{def}</code> : null}</td>
              <td>{what}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
