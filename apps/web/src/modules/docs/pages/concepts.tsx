import { InlineArrow } from "@/components/common/inline-arrow";
import { A, Code, H2, H3, Note, Table } from "../components/prose";

export function Incidents() {
  return (
    <>
      <H2 id="grouping">How events are grouped</H2>
      <p>
        Every event gets a fingerprint from three things: the error type, the message with its
        variable parts taken out, and where it was thrown (the top stack frame in your code, as file
        and function). Events with the same fingerprint join the same incident.
      </p>
      <p>
        Taking out the variable parts means ids, numbers, quoted values, UUIDs, emails, URLs, dates
        and file paths don't split one bug into many incidents. These two messages are the same
        problem:
      </p>
      <Code lang="text" title="same fingerprint">{`
Order 4812 not found for user "ana@example.com"
Order 9377 not found for user "li@example.com"
`}</Code>
      <p>
        An error without a stack trace has no frame to go by, so its route stands in: the same
        message on <code>/api/cart/:id</code> is one incident.
      </p>

      <H2 id="filters">What's filtered out</H2>
      <p>Before an event becomes part of an incident, the project's filters run:</p>
      <ul>
        <li>
          <strong>Level.</strong> Only <code>error</code> and <code>fatal</code> events count.
          Warnings and info are dropped.
        </li>
        <li>
          <strong>Environments.</strong> If the project lists environments (such as{" "}
          <code>production</code>), events from any other environment are dropped. Events that don't
          say their environment always pass.
        </li>
        <li>
          <strong>Ignore patterns.</strong> Matched against <code>ErrorType: message</code>. A plain
          pattern matches anywhere, ignoring case. Wrap it in slashes for a regular expression, up
          to 10 per project. They run on RE2, so backreferences and lookarounds aren't supported,
          and they see the first 2,000 characters.
        </li>
      </ul>
      <Code lang="text" title="ignore patterns">{`
ResizeObserver loop
/ECONNRESET|socket hang up/
`}</Code>
      <p>
        Set them under the project's{" "}
        <strong>
          Settings <InlineArrow /> Filters
        </strong>
        . Dropped events are counted as ignored in the ingest response.
      </p>

      <H2 id="status">Status</H2>
      <Table>
        <thead>
          <tr>
            <th>Status</th>
            <th>Meaning</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Open</td>
            <td>Being worked on, by IncidentLens or by you.</td>
          </tr>
          <tr>
            <td>Resolved</td>
            <td>
              Closed: recovery was confirmed, or someone clicked <strong>Resolve</strong>.
            </td>
          </tr>
          <tr>
            <td>Ignored</td>
            <td>
              <strong>Ignore future events</strong> was clicked. New events are counted but nothing
              reopens it.
            </td>
          </tr>
        </tbody>
      </Table>

      <H2 id="regressions">Regressions</H2>
      <p>
        When a resolved incident gets a new event, it reopens as a regression: you get a{" "}
        <strong>Regression</strong> notification and it goes back through the pipeline. Incidents
        with a merged fix follow stricter rules, since old code can still be running while the fix
        rolls out. See <A href="/docs/recovery">Recovery</A>.
      </p>

      <H2 id="severity">Severity</H2>
      <p>
        The diagnosis sets an error incident's severity: <code>low</code>, <code>medium</code>,{" "}
        <code>high</code> or <code>critical</code>. Route alerts get theirs from how bad the jump
        is. See <A href="/docs/route-alerts">Route alerts</A>.
      </p>

      <H2 id="events-kept">Events kept</H2>
      <p>
        Each incident counts every occurrence but keeps the latest 50 events in full, which is
        enough for the diagnosis and the incident page.
      </p>
    </>
  );
}

export function RouteAlerts() {
  return (
    <>
      <p>
        Not every problem throws. A route can start failing with 5xx responses, or get slow, with
        nothing useful in the logs. Every two minutes, IncidentLens compares each route's last 10 minutes
        with what's normal for that route, and opens an incident when it's clearly worse.
      </p>
      <Note>
        Route alerts need request metrics: a <A href="/docs/vercel">Vercel log drain</A>, or
        requests sent to the <A href="/docs/http-api#request-metrics">HTTP API</A>.
      </Note>

      <H2 id="what-normal-means">What normal means</H2>
      <p>
        Normal is the same hour on each of the last 7 days, so a route that's always busy at 9am
        isn't flagged for being busy at 9am. A new project without a week of history uses the last 6
        hours instead.
      </p>

      <H2 id="spikes">Error spikes</H2>
      <p>
        A spike opens when the route's 5xx rate in the window reaches a multiple of its normal rate,
        with at least a minimum number of 5xx responses. A route that normally never fails counts as
        failing 0.5% of the time, so one error on a quiet route isn't an infinite jump.
      </p>
      <p>
        The title says what happened:{" "}
        <em>5xx on /api/checkout went from 0.4% to 6% after deploy e3f9a17</em>. Severity is{" "}
        <code>critical</code> at 50% failing, <code>high</code> at 10%, <code>medium</code> below.
      </p>

      <H2 id="slowdowns">Slowdowns</H2>
      <p>
        A slowdown opens when the route's p95 latency (the time the slowest 5% of requests take)
        reaches a multiple of its normal p95. Slowdowns where p95 stays under 300ms are ignored.
        Severity is <code>high</code> at five times normal, <code>medium</code> below.
      </p>

      <H2 id="sensitivity">Sensitivity</H2>
      <p>
        Each project has a sensitivity, under{" "}
        <strong>
          Settings <InlineArrow /> Alerts
        </strong>
        :
      </p>
      <Table>
        <thead>
          <tr>
            <th>Sensitivity</th>
            <th>Spike: error rate</th>
            <th>Spike: minimum 5xx</th>
            <th>Slowdown: p95</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>High</td>
            <td>2× normal</td>
            <td>5</td>
            <td>1.5× normal</td>
          </tr>
          <tr>
            <td>Normal</td>
            <td>3× normal</td>
            <td>20</td>
            <td>2× normal</td>
          </tr>
          <tr>
            <td>Low</td>
            <td>5× normal</td>
            <td>50</td>
            <td>3× normal</td>
          </tr>
        </tbody>
      </Table>
      <p>
        In every case the window needs at least 20 requests, and the baseline at least 50, before
        IncidentLens says anything.
      </p>

      <H2 id="muting">Muting a route</H2>
      <p>
        Some routes are expected to be slow or flaky. On a route alert, choose{" "}
        <strong>Mute this route</strong> from the incident's actions, or list routes under{" "}
        <strong>
          Settings <InlineArrow /> Alerts <InlineArrow /> Muted routes
        </strong>
        . Their errors with stack traces still open incidents as usual.
      </p>

      <H2 id="after-an-alert">After an alert</H2>
      <p>
        A route alert closes itself after 15 minutes back at normal. If it started within 30 minutes
        of a deploy, IncidentLens diagnoses it on its own, with that deploy's commits as the main
        suspects. Otherwise click <strong>Re-analyze</strong> to ask for a diagnosis.
      </p>
    </>
  );
}

export function Diagnosis() {
  return (
    <>
      <p>
        With <strong>Auto-analyze new incidents</strong> on (the default), a diagnosis starts as
        soon as an incident opens. IncidentLens gathers the context from your repository through the
        GitHub App, gives it to your model, then checks what the model says.
      </p>

      <H2 id="what-the-model-sees">What the model sees</H2>
      <ul>
        <li>
          <strong>The files in the stack trace</strong>, up to five, read at the commit production
          ran. Short files are shown whole; long ones as the part around the failing line. With no
          stack trace, the route's handler stands in.
        </li>
        <li>
          <strong>The helpers they import</strong>, and the data model (Prisma schemas first), so
          the model knows what a field or a relation really is.
        </li>
        <li>
          <strong>Recent commits</strong> from the last 21 days that touched those files, and the
          last change to each.
        </li>
        <li>
          <strong>The deploy before the problem.</strong> If it started within 30 minutes of a new{" "}
          <code>release</code>, that deploy's commits are the main suspects.
        </li>
        <li>
          <strong>The events:</strong> messages, stacks, request details and context, marked as
          untrusted data.
        </li>
        <li>
          <strong>An existing test</strong> near the failing code, so the regression test it writes
          matches your conventions.
        </li>
      </ul>
      <p>
        In a monorepo, set <strong>App root</strong> in the project's settings (such as{" "}
        <code>apps/web</code>) so stack trace paths map to the right files.
      </p>

      <H2 id="what-comes-back">What comes back</H2>
      <p>
        A title, a one-line summary, the root cause, a category, a severity, a confidence, the
        commit that most likely introduced the bug, and up to eight pieces of evidence. When a code
        change can fix it, also a patch and a regression test; when it can't (a missing environment
        variable, a provider outage), steps for a person instead.
      </p>

      <H2 id="evidence">Checked evidence</H2>
      <p>
        Each piece of evidence is a claim plus a quote from a file, a commit or an event. IncidentLens
        checks every quote against the real source in code: the quote has to appear at the cited
        lines, or within a few lines of them. The incident page shows which pieces checked out, such
        as <em>5/6 verified</em>.
      </p>
      <p>
        If none of the evidence checks out, the diagnosis is treated as a guess: its confidence is
        capped at 50% and no pull request opens on its own.
      </p>

      <H2 id="when-its-wrong">When it's wrong</H2>
      <ul>
        <li>
          <strong>Re-analyze</strong> runs the diagnosis again.
        </li>
        <li>
          <strong>The incident chat</strong> answers questions with the same context the diagnosis
          had.
        </li>
        <li>
          <strong>Hand off</strong> gives you a brief to paste into your coding agent, or a command
          that runs it. See <A href="/docs/cli#fix">CLI</A>.
        </li>
      </ul>
    </>
  );
}

export function Fixes() {
  return (
    <>
      <H2 id="patch-rules">Patch rules</H2>
      <p>
        Log lines and stack traces can carry text an attacker controls, and CI runs on pull request
        branches with your repository's secrets. So every patch is held to rules that are enforced
        in code, not asked of the model:
      </p>
      <ul>
        <li>
          <strong>Only files the model was shown</strong> may change, and no new source files are
          created. The regression test is the one new file.
        </li>
        <li>
          <strong>Protected files are never edited:</strong> CI configuration and{" "}
          <code>.github/</code>, dependency manifests and lockfiles, Dockerfiles and compose files,{" "}
          <code>*.config.*</code> build files, deployment config, <code>.env</code> files, shell
          scripts, keys and certificates.
        </li>
        <li>
          <strong>Patches stay small:</strong> at most 60 changed lines.
        </li>
        <li>
          <strong>Every changed file must still parse.</strong> Edits that break the syntax are
          rejected.
        </li>
        <li>
          <strong>Risky additions wait for you.</strong> A patch that adds a URL, a network call, a
          process, dynamic code, environment access, file system access or encoded data is held: the
          incident says why, and it never becomes a PR on its own.
        </li>
      </ul>

      <H2 id="proof">Proof</H2>
      <p>
        A patch is only trusted once a test shows the bug and the fix. In your{" "}
        <A href="/docs/sandbox">sandbox</A>, IncidentLens:
      </p>
      <ol>
        <li>
          Takes your repository at the commit production ran (the event's <code>release</code>), or
          the default branch when it doesn't know.
        </li>
        <li>
          Adds the model's regression test and runs it with your own test command, 3 times. It must
          fail every time, with the production error: the same error type and the same message, or
          the same HTTP status production returned.
        </li>
        <li>Applies the patch and runs the test 3 more times. It must pass every time.</li>
      </ol>
      <p>
        Only then is the fix <strong>verified</strong>. Without a sandbox, or when the test can't
        reproduce the failure, the fix is labeled <em>Incident fix unverified</em> and no PR opens
        on its own. You can still read it and click <strong>Open PR anyway</strong>.
      </p>

      <H2 id="the-pull-request">The pull request</H2>
      <p>A verified fix opens a pull request, when the project allows it:</p>
      <ul>
        <li>
          On a new branch named after the incident, such as{" "}
          <code>hotfix/hf-012-checkout-fails-on-an-empty-cart</code>, from your base branch.
        </li>
        <li>With the patch and the regression test, so the test ships with the fix.</li>
        <li>
          With a body that has the root cause, the evidence, and a table of the runs before and
          after the fix and the CI result.
        </li>
        <li>
          As a draft, if <strong>Open as draft</strong> is on.
        </li>
      </ul>
      <p>
        With <strong>Open pull requests automatically</strong> off, the fix waits on the incident
        for you to click <strong>Open pull request</strong>. Next, IncidentLens{" "}
        <A href="/docs/ci-and-merge">waits for your CI</A>.
      </p>
    </>
  );
}

export function CiAndMerge() {
  return (
    <>
      <H2 id="waiting-for-ci">Waiting for CI</H2>
      <p>
        After it opens a pull request, IncidentLens watches the checks GitHub reports on it, every 30
        seconds. Nobody is asked to merge until they pass. IncidentLens reads checks and statuses; it
        never runs your CI itself.
      </p>
      <ul>
        <li>
          <strong>No checks within 2 minutes:</strong> the repository has no CI for this branch.
        </li>
        <li>
          <strong>Not finished after 30 minutes:</strong> IncidentLens stops waiting and treats it as a
          failure.
        </li>
      </ul>

      <H2 id="when-ci-fails">When CI fails</H2>
      <p>
        IncidentLens reads the failing jobs' logs, picks out the errors and failing tests, and asks the
        model for one corrected patch on top of the branch. The regression test runs again on the
        new commit. If CI fails a second time, it stops and sends <strong>Needs you</strong> with
        what failed.
      </p>

      <H2 id="repos-without-ci">Repositories without CI</H2>
      <p>
        By default a project requires passing CI before merge. Without CI, either turn off{" "}
        <strong>Require passing CI before merge</strong> (the button then reads{" "}
        <strong>Merge without CI results</strong>), or set install, build and test commands under
        the project's <strong>Sandbox</strong> settings: IncidentLens runs them against the pull request
        in the sandbox, as its CI.
      </p>

      <H2 id="merging">Merging</H2>
      <p>
        Merging always takes a person. When the fix is ready you get{" "}
        <strong>Fix ready to merge</strong>, with the diff, the proof and a Merge button, and you
        can merge from:
      </p>
      <ul>
        <li>
          The incident page, with <strong>Merge PR</strong>
        </li>
        <li>
          Telegram or Slack, with the message's <strong>Merge</strong> button
        </li>
        <li>Discord and other channels, through a signed link that opens a confirm page</li>
        <li>
          GitHub itself. The worker checks open IncidentLens PRs every two minutes, so it records a merge
          (or a PR closed without merging) made there within a few minutes.
        </li>
      </ul>
      <p>
        IncidentLens squash-merges. A draft PR is marked ready first. Your branch protection rules still
        apply: if GitHub refuses the merge, the incident says why.
      </p>
      <p>
        <strong>Dismiss</strong> closes the pull request. The incident stays open with its
        diagnosis, for a person to take on.
      </p>
    </>
  );
}

export function Recovery() {
  return (
    <>
      <p>
        Merged code isn't running code. After a merge the incident stays open as{" "}
        <em>Fix merged, recovery unconfirmed</em> until IncidentLens has seen the fix work in production.
      </p>

      <H2 id="finding-the-release">Finding the release with the fix</H2>
      <p>
        IncidentLens learns about releases from the <code>release</code> on incoming events and requests:
        the first time a new release shows up, that's when it went live. When a release appears
        whose commit contains the merge commit, the fix is live.
      </p>
      <Note>
        Recovery is confirmed against releases, so send the deployed commit SHA as{" "}
        <code>release</code>. Vercel drains and the CLI do this for you.
      </Note>

      <H2 id="the-clean-hour">The clean hour</H2>
      <p>From the moment the fix's release goes live:</p>
      <ul>
        <li>
          <strong>No error for 60 minutes</strong> (<code>FIX_VERIFY_MINUTES</code>) confirms
          recovery, as long as the route served at least 10 requests without a 5xx in that time (
          <code>FIX_VERIFY_MIN_REQUESTS</code>). Quiet only counts if the fixed path was used. For
          an error with no route, any of the project's requests count.
        </li>
        <li>
          <strong>Not enough traffic yet:</strong> IncidentLens keeps waiting, for up to 72 hours (
          <code>FIX_VERIFY_MAX_WAIT_HOURS</code>), then leaves the incident for a person to close.
        </li>
        <li>
          <strong>No request metrics at all:</strong> a project that has never sent requests (only
          the CLI, Sentry or raw logs) has no traffic to count, so 60 minutes without the error is
          enough.
        </li>
      </ul>
      <p>
        On confirmation you get <strong>Recovery confirmed</strong>, the incident resolves, and a
        PagerDuty page, if any, resolves with it.
      </p>

      <H2 id="when-the-fix-didnt-hold">When the fix didn't hold</H2>
      <p>
        An error from the fix's release, or a later one, means the fix didn't work. You get{" "}
        <strong>The fix didn't hold</strong>, and the incident reopens and goes back through the
        pipeline. The next diagnosis knows what was tried.
      </p>
      <p>
        Errors from older releases still rolling out don't count; they're just added to the count.
        Errors with no release at all count once the deploy grace period has passed (10 minutes,{" "}
        <code>FIX_GRACE_MINUTES</code>).
      </p>

      <H3 id="no-new-release">No new release</H3>
      <p>
        If no release with the fix ever shows up, IncidentLens can't tell whether it worked, so it doesn't
        guess: the incident stays unconfirmed until a person closes it.
      </p>
    </>
  );
}
