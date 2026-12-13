import { logger } from "../../lib/logger";
import {
  runSteps,
  SANDBOX_TIMEOUT_MS,
  type SandboxResult,
  type SandboxRunInput,
  type SandboxRunner,
  type SandboxSession,
} from "./runner";

const REPO = "/tmp/repo";

export interface DockerRunnerOptions {
  image: string;
  /** Docker CLI binary. */
  docker?: string;
}

interface Exec {
  exitCode: number | null;
  output: string;
}

async function spawn(
  argv: string[],
  opts: { stdin?: ArrayBuffer | string; timeoutMs?: number } = {},
): Promise<Exec> {
  const proc = Bun.spawn(argv, {
    stdin: opts.stdin === undefined ? "ignore" : new Blob([opts.stdin]),
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  const timer = opts.timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        proc.kill();
      }, opts.timeoutMs)
    : null;
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (timer) clearTimeout(timer);
  return {
    exitCode: timedOut ? null : code,
    output: `${stdout}\n${stderr}${timedOut ? "\n[hotfix] timed out" : ""}`,
  };
}

/**
 * Whether the Docker CLI can reach a daemon. Null when it can, else why not, for a startup
 * warning: a missing socket would otherwise only show up as a failed reproduction later.
 */
export async function dockerUnavailableReason(docker = "docker"): Promise<string | null> {
  try {
    const r = await spawn([docker, "version", "--format", "{{.Server.Version}}"], {
      timeoutMs: 15_000,
    });
    return r.exitCode === 0 ? null : r.output.trim().split("\n").pop() || "docker version failed";
  } catch (err) {
    return (err as Error).message || "the docker CLI isn't installed";
  }
}

/**
 * A throwaway local container per run, for self-hosting and development without E2B.
 *  - Runs as an unprivileged user with no capabilities, limited memory, CPU and processes.
 *  - Only the repo archive (plus the patch and regression test) goes in: no Hotfix secrets,
 *    tokens or env vars.
 *  - Network is on for `install`, then the container is disconnected from every network
 *    before build and tests.
 *  - The container is removed afterwards, whatever happens.
 */
export class DockerRunner implements SandboxRunner {
  readonly name = "Docker";
  private readonly docker: string;
  constructor(private readonly opts: DockerRunnerOptions) {
    this.docker = opts.docker ?? "docker";
  }

  async run(input: SandboxRunInput): Promise<SandboxResult> {
    const started = Date.now();
    const deadline = started + SANDBOX_TIMEOUT_MS;
    const name = `hotfix-sandbox-${crypto.randomUUID().slice(0, 12)}`;
    const d = this.docker;
    try {
      const created = await spawn(
        [
          d,
          "run",
          "-d",
          "--name",
          name,
          "--user",
          "1000:1000",
          "--cap-drop",
          "ALL",
          "--security-opt",
          "no-new-privileges",
          "--memory",
          "4g",
          "--cpus",
          "2",
          "--pids-limit",
          "1024",
          "--network",
          "bridge",
          "-e",
          "HOME=/tmp/home",
          "-e",
          "CI=true",
          "--entrypoint",
          "sleep",
          this.opts.image,
          String(Math.ceil((SANDBOX_TIMEOUT_MS + 120_000) / 1000)),
        ],
        { timeoutMs: 120_000 },
      );
      if (created.exitCode !== 0)
        throw new Error(`docker run failed: ${created.output.trim().slice(-300)}`);
      const extracted = await spawn(
        [
          d,
          "exec",
          "-i",
          name,
          "sh",
          "-c",
          `mkdir -p ${REPO} /tmp/home && tar xzf - -C ${REPO} --strip-components=1`,
        ],
        { stdin: input.tarball, timeoutMs: 120_000 },
      );
      if (extracted.exitCode !== 0)
        throw new Error(`could not unpack the repository: ${extracted.output.trim().slice(-300)}`);

      const session: SandboxSession = {
        writeFile: async (path, content) => {
          const r = await spawn(
            [
              d,
              "exec",
              "-i",
              name,
              "sh",
              "-c",
              'mkdir -p "$(dirname "$1")" && cat > "$1"',
              "sh",
              `${REPO}/${path}`,
            ],
            { stdin: content, timeoutMs: 30_000 },
          );
          if (r.exitCode !== 0) throw new Error(`could not write ${path}`);
        },
        disableNetwork: async () => {
          const inspect = await spawn(
            [
              d,
              "inspect",
              "-f",
              "{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}",
              name,
            ],
            { timeoutMs: 30_000 },
          );
          for (const network of inspect.output.trim().split(/\s+/).filter(Boolean)) {
            const r = await spawn([d, "network", "disconnect", "-f", network, name], {
              timeoutMs: 30_000,
            });
            if (r.exitCode !== 0) throw new Error(`could not cut network access (${network})`);
          }
        },
        exec: (command, timeoutMs) =>
          spawn([d, "exec", "-w", REPO, name, "sh", "-c", command], { timeoutMs }),
      };
      const { status, steps } = await runSteps(session, input, deadline);
      return { status, steps, durationMs: Date.now() - started };
    } catch (err) {
      logger.warn("docker sandbox run failed", { err });
      return {
        status: "error",
        steps: [],
        error: (err as Error).message?.slice(0, 300) ?? String(err),
        durationMs: Date.now() - started,
      };
    } finally {
      await spawn([d, "rm", "-f", name], { timeoutMs: 60_000 }).catch(() => {});
    }
  }
}
