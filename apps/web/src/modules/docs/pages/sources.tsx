import { InlineArrow } from "@/components/common/inline-arrow";
import { A, Code, H2, H3, Note, Table } from "../components/prose";

export function Vercel() {
  return (
    <>
      <p>
        A Vercel log drain is the most complete source. Along with errors, it sends every request
        your functions and edge middleware serve, so IncidentLens knows each route's error rate and
        latency. It needs that for <A href="/docs/route-alerts">route alerts</A>, and to check that
        the route that broke served traffic again before it confirms{" "}
        <A href="/docs/recovery">recovery</A>.
      </p>
      <Note>
        Vercel must be able to reach your instance. See <A href="/docs/deploy">Deploying</A>.
      </Note>

      <H2 id="add-the-drain">Add the drain</H2>
      <ol>
        <li>
          In IncidentLens, open the project's <strong>Connect</strong> tab and copy the{" "}
          <strong>Log drain endpoint</strong>. It ends in <code>/vercel</code>.
        </li>
        <li>
          In Vercel, open{" "}
          <strong>
            Team Settings <InlineArrow /> Drains <InlineArrow /> Add Drain
          </strong>{" "}
          and pick <strong>Logs</strong>.
        </li>
        <li>
          Select your project, the <strong>Functions</strong> and <strong>Edge</strong> sources, and
          the <strong>Production</strong> environment.
        </li>
        <li>
          Paste the endpoint as the URL, with delivery format <strong>JSON</strong>.
        </li>
      </ol>

      <H2 id="verify-and-sign">Verify and sign</H2>
      <p>
        If Vercel shows a verification token, paste it in the project's{" "}
        <strong>
          Settings <InlineArrow /> Webhook security <InlineArrow /> Vercel verify token
        </strong>
        , save, then click verify in Vercel. IncidentLens answers with the token.
      </p>
      <p>
        Paste the drain's secret into <strong>Vercel drain secret</strong> too. From then on, IncidentLens
        rejects any request whose <code>x-vercel-signature</code> doesn't match, with a{" "}
        <code>401</code>.
      </p>

      <H2 id="what-hotfix-reads">What IncidentLens reads</H2>
      <ul>
        <li>
          <strong>Errors:</strong> log lines with a stack trace or an error level, and 5xx responses
          even when nothing was logged.
        </li>
        <li>
          <strong>Requests:</strong> the route, method, status and duration of every request.
          They're counted per route, not stored.
        </li>
        <li>
          <strong>Releases:</strong> the deployment ID. IncidentLens finds the Git commit behind it from
          the commit status Vercel's GitHub integration posts, among the latest 20 commits on your
          default branch, so problems link to the deploy that started them. Without that
          integration, or for an older or preview deployment, the commit stays unknown: IncidentLens then
          reproduces on the default branch and says so.
        </li>
      </ul>
    </>
  );
}

export function Sentry() {
  return (
    <>
      <p>
        If you already report errors to Sentry, forward them with an internal integration. Sentry
        sends errors only, so for route alerts, and for recovery that waits for traffic on the fixed
        route, also send request metrics through <A href="/docs/vercel">Vercel</A> or the{" "}
        <A href="/docs/http-api">HTTP API</A>.
      </p>
      <Note>
        Sentry must be able to reach your instance. See <A href="/docs/deploy">Deploying</A>.
      </Note>

      <H2 id="create-the-integration">Create the integration</H2>
      <ol>
        <li>
          In IncidentLens, open the project's <strong>Connect</strong> tab and copy the{" "}
          <strong>Webhook URL</strong>. It ends in <code>/sentry</code>.
        </li>
        <li>
          In Sentry, go to{" "}
          <strong>
            Settings <InlineArrow /> Developer Settings <InlineArrow /> Custom Integrations{" "}
            <InlineArrow /> Create New Integration <InlineArrow /> Internal
          </strong>
          .
        </li>
        <li>
          Paste the URL as the <strong>Webhook URL</strong> and turn on{" "}
          <strong>Alert Rule Action</strong>.
        </li>
        <li>
          Under permissions, grant <strong>Issue &amp; Event: Read</strong>. Under webhooks,
          subscribe to <strong>issue</strong> and <strong>error</strong>.
        </li>
        <li>Create an alert rule whose action sends a notification through the integration.</li>
      </ol>

      <H2 id="verify-signatures">Verify signatures</H2>
      <p>
        Copy the integration's <strong>Client Secret</strong> into the project's{" "}
        <strong>
          Settings <InlineArrow /> Webhook security <InlineArrow /> Sentry client secret
        </strong>
        . IncidentLens then checks <code>sentry-hook-signature</code> on every request and rejects the
        ones that don't match.
      </p>
      <p>
        Installation and metric alert hooks are accepted and ignored, so Sentry's own checks pass.
      </p>
    </>
  );
}

export function Cli() {
  return (
    <>
      <p>
        <code>hotfix-cli</code> is a single Node file, so <code>npx</code> runs it with nothing to
        install. It reports to the same <A href="/docs/http-api">ingest endpoints</A> as everything
        else.
      </p>

      <H2 id="init">Connect a folder</H2>
      <p>
        Copy the command from the project's{" "}
        <strong>
          Connect <InlineArrow /> CLI
        </strong>{" "}
        tab. It checks the key against your instance and saves it.
      </p>
      <Code>{`
npx hotfix-cli init --url https://hotfix.example.com --key hf_xxx
npx hotfix-cli test
`}</Code>
      <p>
        <code>init</code> writes <code>.hotfixrc</code> in the current folder, readable only by you,
        and adds it to <code>.gitignore</code>. Commands look for it in the current folder, then
        each parent, then your home folder. <code>test</code> sends a sample error.
      </p>

      <H2 id="run">Wrap a command</H2>
      <p>
        <code>run</code> starts any command with its output passed straight through. When the output
        shows a crash or a stack trace, the CLI reports it, once per distinct error.
      </p>
      <Code>{`
npx hotfix-cli run -- npm run dev
npx hotfix-cli run --env staging -- node dist/server.js
`}</Code>

      <H3 id="fix-with">Fix crashes as they happen</H3>
      <p>
        With <code>--fix-with</code>, each new crash also goes to Claude Code or Codex in the
        current checkout, on your own subscription. The agent has to be installed and on your{" "}
        <code>PATH</code>.
      </p>
      <Code>{`
npx hotfix-cli run --fix-with claude -- npm run dev
`}</Code>

      <H2 id="pipe">Pipe a log stream</H2>
      <p>
        <code>pipe</code> reads logs from standard input, passes them through, and reports the
        errors it finds. Anything that writes logs works.
      </p>
      <Code>{`
docker logs -f api 2>&1 | npx hotfix-cli pipe --service api
kubectl logs -f deploy/api | npx hotfix-cli pipe
journalctl -fu api | npx hotfix-cli pipe --quiet
`}</Code>
      <p>
        <code>--service</code> labels where the errors came from. <code>--quiet</code> stops the
        pass-through. Pass the commit the logged app runs with <code>--release</code> (or{" "}
        <code>HOTFIX_RELEASE</code>), so IncidentLens reproduces on that commit and can tell when a fix
        has shipped. <code>pipe</code> never guesses it from the folder you run it in.
      </p>

      <H2 id="fix">Hand an incident to your agent</H2>
      <p>
        <code>fix</code> fetches an incident's brief (the diagnosis, the stack and the proposed
        diff) and starts your agent with it in the current checkout. Without an ID it takes the
        project's most recent open incident. Without <code>--agent</code> it uses Claude Code if
        it's installed, else Codex.
      </p>
      <Code>{`
npx hotfix-cli fix HF-012 --agent codex
npx hotfix-cli fix --print > brief.md
`}</Code>
      <p>
        <code>--print</code> prints the brief instead, for Cursor or any other tool. The dashboard
        has the same brief under <strong>Hand off</strong> on each incident.
      </p>

      <H2 id="options">Options</H2>
      <Table>
        <thead>
          <tr>
            <th>Option</th>
            <th>Default</th>
            <th>What it does</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>--url</code>, <code>--key</code>
            </td>
            <td>
              <code>.hotfixrc</code>
            </td>
            <td>
              Your instance and the project's ingest key. Also read from <code>HOTFIX_URL</code> and{" "}
              <code>HOTFIX_KEY</code>.
            </td>
          </tr>
          <tr>
            <td>
              <code>--env</code>
            </td>
            <td>
              <code>development</code>
            </td>
            <td>
              The environment the errors come from. Also <code>HOTFIX_ENV</code>.
            </td>
          </tr>
          <tr>
            <td>
              <code>--release</code>
            </td>
            <td>detected</td>
            <td>The commit the process runs. See below.</td>
          </tr>
          <tr>
            <td>
              <code>--no-report</code>
            </td>
            <td></td>
            <td>
              Watch for crashes without sending them, with <code>--fix-with</code>
            </td>
          </tr>
        </tbody>
      </Table>

      <H3 id="release-detection">How the release is found</H3>
      <p>
        IncidentLens reproduces a bug on the commit that crashed, so the CLI tries hard to know it. In
        order: <code>--release</code>, then <code>HOTFIX_RELEASE</code>, then the commit variable
        your platform sets (<code>VERCEL_GIT_COMMIT_SHA</code>, <code>RENDER_GIT_COMMIT</code>,{" "}
        <code>RAILWAY_GIT_COMMIT_SHA</code>, <code>GITHUB_SHA</code> and others), then the git{" "}
        <code>HEAD</code> of a clean checkout. A checkout with uncommitted changes isn't any commit,
        so then no release is sent and IncidentLens reproduces on the default branch.
      </p>
    </>
  );
}

const FIELDS: [string, string, string][] = [
  ["message", "string", "Required. The error message, up to 20,000 characters."],
  [
    "stack",
    "string",
    "The stack trace. IncidentLens reads the files in it, so send it when you have it.",
  ],
  ["errorType", "string", "The error's class, such as TypeError."],
  ["level", "string", "fatal, error, warning or info. Only fatal and error open incidents."],
  ["environment", "string", "Such as production. Projects can accept only some environments."],
  [
    "release",
    "string",
    "The deployed Git commit SHA. Links errors to deploys and confirms recovery.",
  ],
  ["service", "string", "Which app or process sent it."],
  ["url", "string", "The full URL that failed."],
  ["route", "string", "The route pattern, such as /api/cart/:id. Groups errors without a stack."],
  ["method", "string", "The HTTP method."],
  ["status", "number", "The response status, 100 to 599."],
  ["durationMs", "number", "How long the request took."],
  ["timestamp", "string | number", "When it happened: ISO 8601 or epoch milliseconds."],
  ["context", "object", "Anything else, shown on the incident."],
];

export function HttpApi() {
  return (
    <>
      <p>
        Every project has an ingest key, part of each URL below. The project's{" "}
        <strong>Connect</strong> tab shows them with the key filled in. No other authentication is
        needed, so treat the key as a secret and rotate it from the project's settings if it leaks.
      </p>
      <Table>
        <thead>
          <tr>
            <th>Endpoint</th>
            <th>Body</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>POST /api/v1/ingest/&lt;key&gt;/events</code>
            </td>
            <td>JSON events</td>
          </tr>
          <tr>
            <td>
              <code>POST /api/v1/ingest/&lt;key&gt;/text</code>
            </td>
            <td>Raw log text. IncidentLens finds the errors in it.</td>
          </tr>
          <tr>
            <td>
              <code>GET /api/v1/ingest/&lt;key&gt;</code>
            </td>
            <td>Checks a key: returns the project's name and repository.</td>
          </tr>
        </tbody>
      </Table>

      <H2 id="send-an-event">Send an event</H2>
      <Code>{`
curl -X POST https://hotfix.example.com/api/v1/ingest/hf_xxx/events \\
  -H "content-type: application/json" \\
  -d '{
    "message": "Cannot read properties of undefined (reading total)",
    "stack": "TypeError: ...\\n    at calcTotal (src/cart.ts:18:24)",
    "errorType": "TypeError",
    "environment": "production",
    "release": "e3f9a17"
  }'
`}</Code>
      <p>
        The body can be one event, an array of up to 500, or <code>{'{ "events": [...] }'}</code>.
      </p>

      <H3 id="from-node">From Node</H3>
      <Code lang="js" title="server.js">{`
process.on("uncaughtException", (err) => {
  fetch(process.env.HOTFIX_INGEST_URL + "/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: err.message,
      stack: err.stack,
      errorType: err.name,
      environment: process.env.NODE_ENV,
      release: process.env.GIT_SHA,
    }),
  });
});
`}</Code>

      <H2 id="fields">Fields</H2>
      <Table>
        <thead>
          <tr>
            <th>Field</th>
            <th>Type</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          {FIELDS.map(([f, t, d]) => (
            <tr key={f}>
              <td>
                <code>{f}</code>
              </td>
              <td>{t}</td>
              <td>{d}</td>
            </tr>
          ))}
        </tbody>
      </Table>

      <H2 id="request-metrics">Request metrics</H2>
      <p>
        To get <A href="/docs/route-alerts">route alerts</A> without Vercel, and{" "}
        <A href="/docs/recovery">recovery</A> that waits for traffic on the fixed route, send your
        requests too, with <code>route</code>, <code>method</code>, <code>status</code> and{" "}
        <code>durationMs</code>. A request with a status below 500 and no stack or error level only
        counts toward the route's numbers; it never becomes an incident. Batch them: up to 500 per
        call.
      </p>
      <Code lang="json" title="request body">{`
[
  {
    "message": "GET /api/cart",
    "route": "/api/cart",
    "method": "GET",
    "status": 200,
    "durationMs": 84
  },
  {
    "message": "POST /api/cart",
    "route": "/api/cart",
    "method": "POST",
    "status": 500,
    "durationMs": 31
  }
]
`}</Code>

      <H2 id="raw-logs">Raw logs</H2>
      <p>
        Post log text as the body, or as JSON with <code>text</code> plus optional{" "}
        <code>environment</code>, <code>release</code> and <code>service</code>. IncidentLens finds the
        stack traces from Node, Bun, Next.js, Python and Go.
      </p>
      <Code>{`
curl -X POST https://hotfix.example.com/api/v1/ingest/hf_xxx/text \\
  -H "content-type: text/plain" \\
  --data-binary @api.log
`}</Code>

      <H2 id="responses">Responses and limits</H2>
      <p>
        A successful call returns how many events were accepted, how many were ignored by the
        project's filters, and the incidents they joined. Each key takes up to 1,200 calls a minute;
        past that, calls get a <code>429</code>.
      </p>
    </>
  );
}
