import { InlineArrow } from "@/components/common/inline-arrow";
import { GITHUB_URL } from "@/modules/marketing/constants";
import { A, Cards, Code, H2, H3, Note, Pipeline, Table } from "../components/prose";

export function Introduction() {
  return (
    <>
      <p>
        You send IncidentLens your production errors. For each new problem it reads the code involved,
        names the cause with evidence it has checked, writes a patch and a regression test, and
        proves both in a sandbox. Then it opens a pull request, waits for your CI and asks you to
        merge, from the dashboard or a chat message. After the merge it keeps watching until a
        release with the fix has run clean.
      </p>
      <Pipeline
        stages={["Caught", "Diagnosed", "Reproduced", "PR & CI", "Merged", "Recovered"]}
        caption="Every incident moves through these stages. The incident page shows where it is, and IncidentLens tells you when it stops early and why."
      />

      <H2 id="concepts">Concepts</H2>
      <Table>
        <thead>
          <tr>
            <th>Term</th>
            <th>What it means</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Project</td>
            <td>
              One GitHub repository. It has its own ingest key, filters, alert sensitivity and
              sandbox commands.
            </td>
          </tr>
          <tr>
            <td>Event</td>
            <td>One error report: a message, usually a stack trace, and what you know about it.</td>
          </tr>
          <tr>
            <td>Incident</td>
            <td>
              One problem. Every event with the same fingerprint joins the same incident, so ten
              thousand copies of a bug are one incident, named like <code>HF-012</code>.
            </td>
          </tr>
          <tr>
            <td>Route alert</td>
            <td>
              An incident IncidentLens opens on its own when a route's error rate or p95 latency jumps
              above its normal.
            </td>
          </tr>
          <tr>
            <td>Diagnosis</td>
            <td>
              The root cause, with evidence quoted from your files, commits and events. IncidentLens
              checks every quote against the source.
            </td>
          </tr>
          <tr>
            <td>Fix</td>
            <td>
              A small patch plus a regression test. It's verified when the test fails on the commit
              production ran and passes with the patch, 3 times out of 3.
            </td>
          </tr>
          <tr>
            <td>Recovery</td>
            <td>
              Confirmed when a release that contains the merged fix has run for an hour without the
              error, and served the route if the project sends request metrics.
            </td>
          </tr>
        </tbody>
      </Table>

      <H2 id="where-it-runs">Where it runs</H2>
      <p>
        IncidentLens is self-hosted: Postgres, an API, a background worker and the web dashboard, on your
        own server. It uses the model key you add, and your code goes only to that model and, if you
        set one up, your sandbox. The only thing it sends us is a daily anonymous count, which{" "}
        <A href="/docs/security#telemetry">you can turn off</A>. If you'd rather not run a server,
        the same software runs as a paid hosted service at incidentlens.dev.
      </p>

      <H2 id="next-steps">Next steps</H2>
      <Cards
        items={[
          {
            href: "/docs/quick-start",
            title: "Quick start",
            body: "Run it with Docker Compose and send a test error.",
          },
          {
            href: "/docs/vercel",
            title: "Send errors",
            body: "Connect Vercel, Sentry, the CLI or the HTTP API.",
          },
          {
            href: "/docs/fixes",
            title: "Fixes and proof",
            body: "The rules every patch follows, and how it's proven.",
          },
          {
            href: "/docs/security",
            title: "Security",
            body: "What IncidentLens can touch, and what it sends where.",
          },
        ]}
      />
    </>
  );
}

export function QuickStart() {
  return (
    <>
      <H2 id="before-you-start">Before you start</H2>
      <ul>
        <li>A machine with Docker and Docker Compose</li>
        <li>A GitHub account with access to the repository you want fixed</li>
        <li>
          A model: an Anthropic, OpenAI or OpenRouter key, or a local model server. See{" "}
          <A href="/docs/models">Models</A>.
        </li>
      </ul>

      <H2 id="start-hotfix">1. Start IncidentLens</H2>
      <p>
        Clone the repository and create <code>.env</code> with two random secrets. Compose refuses
        to start without them.
      </p>
      <Code>{`
git clone ${GITHUB_URL}.git && cd hotfix
cp .env.example .env
perl -pi -e "s/^ENCRYPTION_KEY=.*/ENCRYPTION_KEY=$(openssl rand -hex 32)/" .env
perl -pi -e "s/^SESSION_SECRET=.*/SESSION_SECRET=$(openssl rand -hex 32)/" .env
docker compose up -d --build
`}</Code>
      <p>
        This builds and starts four containers: <code>postgres</code>, <code>api</code>,{" "}
        <code>worker</code> and <code>web</code>. The API applies database migrations each time it
        starts. Open <code>http://localhost:3000</code> when <code>docker compose ps</code> shows
        them running.
      </p>

      <H2 id="connect-github">2. Connect GitHub</H2>
      <p>
        The sign-in page offers <strong>Create GitHub App</strong>. It sends you to GitHub with the
        app filled in; click <strong>Create</strong> there and you're back on the sign-in page.
        Click <strong>Continue with GitHub</strong> to sign in. The first person to sign in owns
        this instance, and sign-ups are closed after that.
      </p>
      <p>
        Then install the app on the repositories IncidentLens may read and open pull requests on:{" "}
        <strong>
          Settings <InlineArrow /> GitHub &amp; sandbox
        </strong>
        .
      </p>

      <H2 id="add-a-model">3. Add a model</H2>
      <p>
        In{" "}
        <strong>
          Settings <InlineArrow /> AI provider
        </strong>
        , pick a provider, a model and paste the key. IncidentLens uses it for diagnoses, patches and the
        incident chat.
      </p>

      <H2 id="create-a-project">4. Create a project</H2>
      <p>
        <strong>
          Projects <InlineArrow /> New project
        </strong>
        , with the repository's owner, name and the branch pull requests should target. The
        project's <strong>Connect</strong> tab shows its ingest URLs with the key filled in.
      </p>

      <H2 id="send-a-test-error">5. Send a test error</H2>
      <p>
        On the <strong>Connect</strong> tab, click <strong>Send a test error</strong>. IncidentLens fires
        a sample <code>TypeError</code> into the project and opens an incident for it. It usually
        ends with a diagnosis and no pull request, since the sample isn't in your code.
      </p>
      <Note>
        If notifications are set up, the sample also sends its first message, so you can see the
        channel works.
      </Note>

      <H2 id="whats-next">What's next</H2>
      <Cards
        items={[
          {
            href: "/docs/vercel",
            title: "Send real errors",
            body: "Vercel, Sentry, the CLI, or any HTTP client.",
          },
          {
            href: "/docs/sandbox",
            title: "Add a sandbox",
            body: "Without one, fixes stay unverified and no PR opens on its own.",
          },
          {
            href: "/docs/notifications",
            title: "Get notified",
            body: "Telegram and Slack messages come with a Merge button.",
          },
          {
            href: "/docs/deploy",
            title: "Deploy it",
            body: "Vercel and Sentry need a public address to reach.",
          },
        ]}
      />
    </>
  );
}

export function Deploy() {
  return (
    <>
      <H2 id="when-you-need-a-public-address">When you need a public address</H2>
      <Table>
        <thead>
          <tr>
            <th>Works on localhost</th>
            <th>Needs IncidentLens to be reachable</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>The CLI, piped Docker logs, the HTTP API from the same machine</td>
            <td>Vercel log drains and Sentry webhooks</td>
          </tr>
          <tr>
            <td>Telegram, including its buttons: IncidentLens polls Telegram</td>
            <td>Slack buttons: Slack calls IncidentLens back over HTTPS</td>
          </tr>
          <tr>
            <td>Discord, webhooks and PagerDuty: IncidentLens only sends</td>
            <td>Links in messages, which point at your instance</td>
          </tr>
        </tbody>
      </Table>
      <p>
        A small VPS is enough. For a try-out, a tunnel such as <code>cloudflared</code> works too.
      </p>

      <H2 id="run-it-behind-https">Run it behind HTTPS</H2>
      <p>
        The quickest way on a fresh server with Docker Compose 2.24.4 or newer: point a DNS A record
        at it, open ports 80 and 443, set <code>DOMAIN</code>, <code>APP_URL</code>,{" "}
        <code>TRUST_PROXY=1</code> and a <code>POSTGRES_PASSWORD</code> in <code>.env</code>, and
        start with the server file. It adds Caddy for HTTPS and keeps every other port closed:
      </p>
      <Code>{`
docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build
`}</Code>
      <p>To use a reverse proxy you already run instead:</p>
      <p>
        The <code>web</code> container listens on port 3000 and forwards <code>/api/*</code> to the
        API, so a reverse proxy only needs to reach that one port. With Caddy:
      </p>
      <Code lang="text" title="Caddyfile">{`
hotfix.example.com {
  reverse_proxy localhost:3000
}
`}</Code>
      <p>
        Then set these in <code>.env</code> and restart:
      </p>
      <Code lang="env" title=".env">{`
APP_URL=https://hotfix.example.com
TRUST_PROXY=1
`}</Code>
      <ul>
        <li>
          <code>APP_URL</code> goes into pull requests, chat messages, action links and GitHub
          callbacks. The GitHub App's URLs come from it when the app is created; if you created the
          app on localhost, change its homepage, callback and setup URLs in the app's settings on
          GitHub to the new address.
        </li>
        <li>
          <code>TRUST_PROXY=1</code> tells the API to read the client address from{" "}
          <code>X-Forwarded-For</code>. Only set it when your proxy overwrites that header, or
          clients can fake their address to dodge rate limits.
        </li>
      </ul>

      <H3 id="ports-and-passwords">Ports and passwords</H3>
      <p>
        <code>WEB_PORT</code> changes the published port, and <code>POSTGRES_PASSWORD</code> the
        database password. Postgres isn't published at all; only the API and worker reach it.
      </p>

      <H2 id="keep-the-keys">Keep the keys</H2>
      <p>
        Model keys, GitHub App credentials and chat tokens are encrypted with{" "}
        <code>ENCRYPTION_KEY</code>. Back it up with your database: a backup without the key can't
        decrypt them. <code>SESSION_SECRET</code> signs sessions and action links; changing it signs
        everyone out and voids links already sent.
      </p>
      <Code>{`
docker compose exec postgres pg_dump -U hotfix hotfix > hotfix.sql
`}</Code>
      <p>
        For daily backups, run <code>deploy/backup.sh</code> from cron; the script explains its
        options.
      </p>

      <H2 id="upgrade">Upgrade</H2>
      <Code>{`
git pull
docker compose up -d --build
`}</Code>
      <p>
        Started with the server file? Pass it again, or the upgrade drops Caddy and opens port 3000:
      </p>
      <Code>{`
docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build
`}</Code>
      <p>The API runs any new database migrations as it starts.</p>

      <H2 id="scale-the-worker">Scale the worker</H2>
      <p>
        Diagnoses, pull requests, CI checks and notifications run as jobs from a Postgres queue.
        Compose runs them in the <code>worker</code> container, two at a time. Raise{" "}
        <code>WORKER_CONCURRENCY</code> (up to 16) for more, or start more workers: each job is
        claimed by exactly one.
      </p>
    </>
  );
}
