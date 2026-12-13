import { InlineArrow } from "@/components/common/inline-arrow";
import { A, H2, H3, Table } from "../components/prose";

export function Security() {
  return (
    <>
      <H2 id="what-leaves-your-server">What leaves your server</H2>
      <Table>
        <thead>
          <tr>
            <th>What</th>
            <th>Where it goes</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>The files, commits and events of one incident</td>
            <td>The model provider you chose. With a local model, nowhere.</td>
          </tr>
          <tr>
            <td>Patches and regression tests</td>
            <td>Your repository, as a branch and a pull request</td>
          </tr>
          <tr>
            <td>Incident summaries, diffs and actions</td>
            <td>The notification channels you added</td>
          </tr>
          <tr>
            <td>Your repository at production's and the PR's commit, the patch and the test</td>
            <td>
              Your sandbox, if you set one up: E2B's servers, or a local Docker container that stays
              on your machine
            </td>
          </tr>
          <tr>
            <td>Version, platform and weekly counts, under a random install id</td>
            <td>
              IncidentLens, once a day. <A href="#telemetry">See below</A> for exactly what, and how to
              turn it off.
            </td>
          </tr>
          <tr>
            <td>Anything else</td>
            <td>Nowhere</td>
          </tr>
        </tbody>
      </Table>

      <H2 id="telemetry">Anonymous usage stats</H2>
      <p>
        A self-hosted IncidentLens sends one small report a day so we know how many installs run and
        whether fixes get merged. It goes to PostHog's EU cloud under a random id made at install,
        with IP addresses discarded. It holds:
      </p>
      <ul>
        <li>
          The IncidentLens version, the OS and CPU type, the Bun version, whether it runs in Docker, and
          which sandbox runner is set.
        </li>
        <li>How many users, workspaces and projects there are.</li>
        <li>
          How many incidents were opened, and fixes opened, merged and confirmed, in the last 7
          days. Sample errors aren't counted.
        </li>
      </ul>
      <p>
        It never includes code, errors, stack traces, repository or project names, emails, keys or
        addresses. The worker also sends one note when it starts, with the version and platform
        only.
      </p>
      <p>
        To turn it off, set <code>HOTFIX_TELEMETRY_DISABLED=1</code> for the API and worker.{" "}
        <code>DO_NOT_TRACK=1</code> works too. To see what would be sent, set{" "}
        <code>HOTFIX_TELEMETRY_DEBUG=1</code>: the worker logs each report instead of sending it.
        Development and test runs never send anything.
      </p>

      <H2 id="github">GitHub access</H2>
      <p>
        IncidentLens works through a GitHub App you create and own. It sees only the repositories you
        install it on, and asks for:
      </p>
      <Table>
        <thead>
          <tr>
            <th>Permission</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Contents: write</td>
            <td>Read the files in a stack trace; push fix branches</td>
          </tr>
          <tr>
            <td>Pull requests: write</td>
            <td>Open, update, merge and close its own pull requests</td>
          </tr>
          <tr>
            <td>Issues: write</td>
            <td>Label its pull requests</td>
          </tr>
          <tr>
            <td>Checks and statuses: read</td>
            <td>Wait for your CI. It can't change or rerun it.</td>
          </tr>
          <tr>
            <td>Metadata and email: read</td>
            <td>Sign you in with GitHub</td>
          </tr>
        </tbody>
      </Table>
      <p>
        Each job uses an installation token that expires within an hour. IncidentLens pushes only to
        branches it creates (<code>hotfix/…</code>) and never to your base branch; merges go through
        GitHub, so branch protection applies.
      </p>

      <H2 id="the-model-is-untrusted">The model is untrusted</H2>
      <p>
        Error messages and logs can contain text an attacker wrote, and a model can be talked into
        things. So IncidentLens never relies on the model behaving:
      </p>
      <ul>
        <li>Logs, CI output and commit messages go into prompts marked as untrusted data.</li>
        <li>
          Every piece of evidence is checked against the real source in code before you see it.
        </li>
        <li>
          Patches are held to <A href="/docs/fixes#patch-rules">rules enforced in code</A>: only
          files the model was shown, no build, CI, dependency or secret files, at most 60 lines, and
          risky additions wait for a person.
        </li>
        <li>
          The model never chooses what runs. The sandbox runs only the commands you typed, with the
          network cut after install and no secrets inside.
        </li>
        <li>Nothing merges without a person.</li>
      </ul>

      <H2 id="secrets">Secrets</H2>
      <p>
        Model keys, the E2B key, GitHub App credentials and every notification channel's settings
        (bot tokens, webhook URLs and secrets) are encrypted with AES-256-GCM under your{" "}
        <code>ENCRYPTION_KEY</code>. The dashboard only ever shows a short preview of a saved key.
      </p>

      <H2 id="sign-in">Sign-in and access</H2>
      <ul>
        <li>Sign-in is GitHub only; there are no passwords.</li>
        <li>
          The first person to sign in owns the instance. Sign-ups stay closed unless you set{" "}
          <code>ALLOW_SIGNUP=true</code>, and then each person gets a separate workspace.
        </li>
        <li>Action links in messages are signed, expire after 7 days and open a confirm page.</li>
        <li>
          Telegram and Slack buttons only work for the people you allowed; everyone else is told
          they're not allowed.
        </li>
      </ul>

      <H2 id="ingest">Ingest</H2>
      <p>
        Each project has its own ingest key, rate limited to 1,200 calls a minute and rotatable from
        the project's settings. Vercel and Sentry requests can be required to carry a valid
        signature.
      </p>
    </>
  );
}

export function Troubleshooting() {
  return (
    <>
      <H2 id="events">Events</H2>
      <H3 id="nothing-arrives">Nothing arrives from Vercel or Sentry</H3>
      <p>
        They have to reach your instance over the internet; <code>localhost</code> won't do. See{" "}
        <A href="/docs/deploy">Deploying</A>. If you set a drain secret or a Sentry client secret,
        check it matches: mismatched requests get a <code>401</code>.
      </p>
      <H3 id="events-are-ignored">Events arrive but no incident opens</H3>
      <p>
        The project's filters dropped them. Only <code>error</code> and <code>fatal</code> levels
        count, the environment must be in the project's list (if it has one), and ignore patterns
        must not match. The ingest response says how many were ignored.
      </p>
      <H3 id="too-many-incidents">One bug opens many incidents</H3>
      <p>
        The events differ in error type, or were thrown from different places. Check the{" "}
        <strong>Fingerprint</strong> on each incident. Errors without a stack trace are grouped by
        route, so sending <code>route</code> helps.
      </p>

      <H2 id="diagnoses">Diagnoses</H2>
      <H3 id="no-diagnosis">No diagnosis starts</H3>
      <p>
        Check that a model is set in{" "}
        <strong>
          Settings <InlineArrow /> AI provider
        </strong>
        , that <strong>Auto-analyze new incidents</strong> is on, and that the GitHub App is
        installed on the project's repository. The incident's activity shows why an analysis failed.
      </p>
      <H3 id="local-model">A local model can't be reached</H3>
      <p>
        Inside Docker, <code>localhost</code> is the container. Use{" "}
        <code>http://host.docker.internal:11434/v1</code> for Ollama on the host.
      </p>
      <H3 id="wrong-files">The diagnosis reads the wrong files</H3>
      <p>
        In a monorepo, set <strong>App root</strong> in the project's settings so stack trace paths
        map to repository files.
      </p>

      <H2 id="fixes">Fixes</H2>
      <H3 id="no-pr">A fix is ready but no PR opened</H3>
      <p>The fix card says which of these it is:</p>
      <ul>
        <li>No sandbox, or the regression test didn't reproduce the failure: unverified.</li>
        <li>None of the diagnosis's evidence checked out.</li>
        <li>The patch adds something risky, like a network call, and is held for review.</li>
        <li>
          <strong>Open pull requests automatically</strong> is off.
        </li>
      </ul>
      <p>
        Read the patch, and click <strong>Open PR anyway</strong> if it's right.
      </p>
      <H3 id="no-merge-button">There's no Merge button</H3>
      <p>
        CI hasn't passed yet, or it failed twice and the fix went to a person. Without CI, see{" "}
        <A href="/docs/ci-and-merge#repos-without-ci">Repositories without CI</A>.
      </p>
      <H3 id="recovery-unconfirmed">Recovery stays unconfirmed</H3>
      <p>
        IncidentLens hasn't seen a release that contains the merge, or, in a project that sends request
        metrics, the route hasn't had enough traffic since. Send the deployed commit as{" "}
        <code>release</code>; see <A href="/docs/recovery">Recovery</A>.
      </p>

      <H2 id="notifications">Notifications</H2>
      <H3 id="slack-buttons">Slack buttons do nothing</H3>
      <p>
        Slack calls IncidentLens back at <code>/api/v1/slack/interactions</code> over HTTPS, so your
        instance must be public. Check the signing secret, and that the person clicking is on the
        allowlist.
      </p>
      <H3 id="telegram-chat">Telegram can't find the chat</H3>
      <p>
        Send <code>/start</code> to the bot (or a message in the group) first, then click{" "}
        <strong>Find my chat</strong> again.
      </p>
      <H3 id="links-point-at-localhost">Links in messages point at localhost</H3>
      <p>
        Set <code>APP_URL</code> to your public address and restart.
      </p>
    </>
  );
}
