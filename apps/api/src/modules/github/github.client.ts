import { Octokit } from "@octokit/rest";

/** A repo archive past the size limit. Thrown while downloading, before it's all in memory. */
export class TarballTooLargeError extends Error {
  /** Downloading again won't make it smaller, so jobs fail at once instead of retrying. */
  readonly permanent = true;
  constructor(readonly maxBytes: number) {
    super("the repository is too large");
    this.name = "TarballTooLargeError";
  }
}

/** Reads a body into memory, giving up as soon as it passes `maxBytes`. */
export async function readCapped(
  body: ReadableStream<Uint8Array> | ArrayBuffer | null | undefined,
  maxBytes: number,
): Promise<ArrayBuffer> {
  if (!body) return new ArrayBuffer(0);
  if (body instanceof ArrayBuffer) {
    if (body.byteLength > maxBytes) throw new TarballTooLargeError(maxBytes);
    return body;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new TarballTooLargeError(maxBytes);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out.buffer;
}

export interface CommitSummary {
  sha: string;
  message: string;
  author: string | null;
  date: string | null;
}

/** A check run or commit status, reduced to what Hotfix needs. */
export interface CiCheck {
  /** Check run id (GitHub Actions: also the job id), null for commit statuses. */
  id: number | null;
  name: string;
  /** queued | in_progress | completed (check runs); pending | done (statuses). */
  status: string;
  /** success | failure | neutral | skipped | cancelled | timed_out | action_required | error | … */
  conclusion: string | null;
  url: string | null;
  summary: string | null;
}

export interface CommitDetail extends CommitSummary {
  files: { filename: string; status: string; patch?: string }[];
}

/** Thin, typed wrapper around the GitHub REST API calls Hotfix needs. */
export class GithubClient {
  private readonly octokit: Octokit;
  private treeCache = new Map<string, string[]>();

  constructor(token: string) {
    this.octokit = new Octokit({ auth: token, userAgent: "hotfix-oss" });
  }

  async getLogin(): Promise<string> {
    const { data } = await this.octokit.users.getAuthenticated();
    return data.login;
  }

  async getRepo(owner: string, repo: string) {
    const { data } = await this.octokit.repos.get({ owner, repo });
    return {
      defaultBranch: data.default_branch,
      private: data.private,
      canPush: !!data.permissions?.push,
      htmlUrl: data.html_url,
    };
  }

  async getBranchSha(owner: string, repo: string, branch: string): Promise<string> {
    const { data } = await this.octokit.git.getRef({ owner, repo, ref: `heads/${branch}` });
    return data.object.sha;
  }

  /** All blob paths at a ref (recursive tree). */
  async listFiles(owner: string, repo: string, ref: string): Promise<string[]> {
    const key = `${owner}/${repo}@${ref}`;
    const cached = this.treeCache.get(key);
    if (cached) return cached;
    const { data } = await this.octokit.git.getTree({
      owner,
      repo,
      tree_sha: ref,
      recursive: "true",
    });
    const paths = data.tree.filter((t) => t.type === "blob" && t.path).map((t) => t.path!);
    this.treeCache.set(key, paths);
    return paths;
  }

  /** File contents as UTF-8, or null when missing / binary / too large. */
  async getFile(
    owner: string,
    repo: string,
    path: string,
    ref: string,
    maxBytes?: number,
  ): Promise<string | null> {
    try {
      const { data } = await this.octokit.repos.getContent({ owner, repo, path, ref });
      if (Array.isArray(data) || data.type !== "file") return null;
      if (maxBytes !== undefined && data.size > maxBytes) return null;
      if ("content" in data && data.content && data.encoding === "base64") {
        const text = Buffer.from(data.content, "base64").toString("utf8");
        return text.includes("\u0000") ? null : text;
      }
      // Files over 1MB come back without content; fetch the raw blob.
      const blob = await this.octokit.git.getBlob({ owner, repo, file_sha: data.sha });
      const text = Buffer.from(blob.data.content, "base64").toString("utf8");
      return text.includes("\u0000") ? null : text;
    } catch (err) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
  }

  async listCommits(
    owner: string,
    repo: string,
    opts: { sha: string; path?: string; perPage?: number },
  ) {
    const { data } = await this.octokit.repos.listCommits({
      owner,
      repo,
      sha: opts.sha,
      path: opts.path,
      per_page: opts.perPage ?? 10,
    });
    return data.map(
      (c): CommitSummary => ({
        sha: c.sha,
        message: c.commit.message.split("\n")[0] ?? "",
        author: c.commit.author?.name ?? c.author?.login ?? null,
        date: c.commit.author?.date ?? null,
      }),
    );
  }

  /** gzip tarball of the repo at `ref` (for sandbox checks). */
  /**
   * The repo at `ref` as a gzip tarball. Streamed, so a huge repo fails at `maxBytes` instead of
   * filling memory first.
   */
  async downloadTarball(
    owner: string,
    repo: string,
    ref: string,
    maxBytes = 150 * 1024 * 1024,
  ): Promise<ArrayBuffer> {
    const res = await this.octokit.repos.downloadTarballArchive({
      owner,
      repo,
      ref,
      request: { parseSuccessResponseBody: false },
    });
    const declared = Number(res.headers["content-length"]);
    if (declared > maxBytes) {
      await (res.data as unknown as ReadableStream | null)?.cancel?.().catch(() => {});
      throw new TarballTooLargeError(maxBytes);
    }
    return readCapped(res.data as unknown as ReadableStream<Uint8Array> | ArrayBuffer, maxBytes);
  }

  /** Commits and changed files between two refs (a deploy's range). */
  async compareCommits(owner: string, repo: string, base: string, head: string) {
    const { data } = await this.octokit.repos.compareCommitsWithBasehead({
      owner,
      repo,
      basehead: `${base}...${head}`,
      per_page: 50,
    });
    return {
      commits: data.commits.map(
        (c): CommitSummary => ({
          sha: c.sha,
          message: c.commit.message.split("\n")[0] ?? "",
          author: c.commit.author?.name ?? c.author?.login ?? null,
          date: c.commit.author?.date ?? null,
        }),
      ),
      files: (data.files ?? []).map((f) => ({ filename: f.filename, patch: f.patch })),
    };
  }

  /** Whether `ref` contains `commit` (it's the same commit or a descendant). */
  /**
   * The commit a Vercel deployment was built from. Vercel's GitHub integration posts a commit
   * status per deployment whose link ends in the deployment id without its prefix
   * (`dpl_HxWC...` → `https://vercel.com/<team>/<project>/HxWC...`). Looks at the latest
   * `depth` commits on `branch`.
   */
  async commitForVercelDeployment(
    owner: string,
    repo: string,
    branch: string,
    deploymentId: string,
    depth = 20,
  ): Promise<string | null> {
    const suffix = `/${deploymentId.replace(/^dpl_/, "")}`;
    const { data: commits } = await this.octokit.repos.listCommits({
      owner,
      repo,
      sha: branch,
      per_page: depth,
    });
    for (const c of commits) {
      const { data: statuses } = await this.octokit.repos.listCommitStatusesForRef({
        owner,
        repo,
        ref: c.sha,
        per_page: 100,
      });
      if (statuses.some((s) => s.target_url?.endsWith(suffix))) return c.sha;
    }
    return null;
  }

  async containsCommit(owner: string, repo: string, commit: string, ref: string) {
    try {
      const { data } = await this.octokit.repos.compareCommitsWithBasehead({
        owner,
        repo,
        basehead: `${commit}...${ref}`,
        per_page: 1,
      });
      return data.status === "identical" || data.status === "ahead";
    } catch (err) {
      // Unknown commit (a release built from another repo or a force-pushed branch).
      if ((err as { status?: number }).status === 404) return false;
      throw err;
    }
  }

  async getCommit(owner: string, repo: string, sha: string): Promise<CommitDetail> {
    const { data } = await this.octokit.repos.getCommit({ owner, repo, ref: sha });
    return {
      sha: data.sha,
      message: data.commit.message,
      author: data.commit.author?.name ?? null,
      date: data.commit.author?.date ?? null,
      files: (data.files ?? []).map((f) => ({
        filename: f.filename,
        status: f.status,
        patch: f.patch,
      })),
    };
  }

  /** Create `branch` from `baseSha` with a single commit containing `files`. Returns the commit sha. */
  async commitFiles(opts: {
    owner: string;
    repo: string;
    baseSha: string;
    branch: string;
    message: string;
    files: { path: string; content: string }[];
  }): Promise<string> {
    const { owner, repo } = opts;
    const baseCommit = await this.octokit.git.getCommit({ owner, repo, commit_sha: opts.baseSha });
    const tree = await this.octokit.git.createTree({
      owner,
      repo,
      base_tree: baseCommit.data.tree.sha,
      tree: opts.files.map((f) => ({
        path: f.path,
        mode: "100644" as const,
        type: "blob" as const,
        content: f.content,
      })),
    });
    const commit = await this.octokit.git.createCommit({
      owner,
      repo,
      message: opts.message,
      tree: tree.data.sha,
      parents: [opts.baseSha],
    });
    try {
      await this.octokit.git.createRef({
        owner,
        repo,
        ref: `refs/heads/${opts.branch}`,
        sha: commit.data.sha,
      });
    } catch (err) {
      // Branch exists from a previous attempt: move it.
      if ((err as { status?: number }).status !== 422) throw err;
      await this.octokit.git.updateRef({
        owner,
        repo,
        ref: `heads/${opts.branch}`,
        sha: commit.data.sha,
        force: true,
      });
    }
    return commit.data.sha;
  }

  /** Check runs and legacy commit statuses on a commit (the repo's own CI). */
  async listChecks(owner: string, repo: string, ref: string): Promise<CiCheck[]> {
    const [runs, combined] = await Promise.all([
      this.octokit.checks.listForRef({ owner, repo, ref, per_page: 100, filter: "latest" }),
      this.octokit.repos.getCombinedStatusForRef({ owner, repo, ref, per_page: 100 }),
    ]);
    return [
      ...runs.data.check_runs.map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        conclusion: r.conclusion ?? null,
        url: r.html_url ?? r.details_url ?? null,
        summary:
          [r.output?.title, r.output?.summary, r.output?.text].filter(Boolean).join("\n") || null,
      })),
      ...combined.data.statuses.map((st) => ({
        id: null,
        name: st.context,
        status: st.state === "pending" ? "pending" : "done",
        conclusion: st.state === "pending" ? null : st.state,
        url: st.target_url ?? null,
        summary: st.description ?? null,
      })),
    ];
  }

  /** Error annotations of a check run ("file:line message"). */
  async checkAnnotations(owner: string, repo: string, checkRunId: number): Promise<string[]> {
    const { data } = await this.octokit.checks.listAnnotations({
      owner,
      repo,
      check_run_id: checkRunId,
      per_page: 30,
    });
    return data
      .filter((a) => a.annotation_level !== "notice")
      .map((a) =>
        `${a.path}:${a.start_line} ${a.title ? `${a.title}: ` : ""}${a.message ?? ""}`.trim(),
      );
  }

  /**
   * Log of a GitHub Actions job. Needs the optional `actions: read` permission; returns null
   * without it, and Hotfix falls back to the check's annotations.
   */
  async jobLog(owner: string, repo: string, jobId: number): Promise<string | null> {
    try {
      const res = await this.octokit.actions.downloadJobLogsForWorkflowRun({
        owner,
        repo,
        job_id: jobId,
      });
      return typeof res.data === "string" ? res.data : String(res.data ?? "");
    } catch {
      return null;
    }
  }

  async openPullRequest(opts: {
    owner: string;
    repo: string;
    head: string;
    base: string;
    title: string;
    body: string;
    draft?: boolean;
    labels?: string[];
  }) {
    const { data } = await this.octokit.pulls.create({
      owner: opts.owner,
      repo: opts.repo,
      head: opts.head,
      base: opts.base,
      title: opts.title,
      body: opts.body,
      draft: opts.draft,
    });
    try {
      await this.octokit.issues.addLabels({
        owner: opts.owner,
        repo: opts.repo,
        issue_number: data.number,
        labels: opts.labels ?? ["hotfix"],
      });
    } catch {
      // Labels are best effort (token may lack issues:write).
    }
    return { number: data.number, url: data.html_url };
  }

  /** Best effort, like the labels at creation. */
  async addLabels(owner: string, repo: string, number: number, labels: string[]) {
    try {
      await this.octokit.issues.addLabels({ owner, repo, issue_number: number, labels });
    } catch {
      // The token may lack issues:write.
    }
  }

  async getPullRequest(owner: string, repo: string, number: number) {
    const { data } = await this.octokit.pulls.get({ owner, repo, pull_number: number });
    return {
      state: data.state,
      merged: data.merged,
      draft: !!data.draft,
      mergeable: data.mergeable,
      headSha: data.head.sha,
      mergeCommitSha: data.merge_commit_sha,
      mergedAt: data.merged_at ? new Date(data.merged_at) : null,
    };
  }

  async updatePullRequestBody(owner: string, repo: string, number: number, body: string) {
    await this.octokit.pulls.update({ owner, repo, pull_number: number, body });
  }

  async markReadyForReview(owner: string, repo: string, number: number) {
    // Draft → ready requires GraphQL.
    const { data } = await this.octokit.pulls.get({ owner, repo, pull_number: number });
    await this.octokit.graphql(
      `mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { clientMutationId } }`,
      { id: data.node_id },
    );
  }

  async mergePullRequest(owner: string, repo: string, number: number, title: string, sha?: string) {
    const { data } = await this.octokit.pulls.merge({
      owner,
      repo,
      pull_number: number,
      merge_method: "squash",
      commit_title: title,
      sha,
    });
    return { sha: data.sha, merged: data.merged };
  }

  async closePullRequest(owner: string, repo: string, number: number) {
    await this.octokit.pulls.update({ owner, repo, pull_number: number, state: "closed" });
  }

  async deleteBranch(owner: string, repo: string, branch: string) {
    try {
      await this.octokit.git.deleteRef({ owner, repo, ref: `heads/${branch}` });
    } catch {
      // Already gone (auto-delete on merge).
    }
  }
}
