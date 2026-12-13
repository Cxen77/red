import { CommandExitError, Sandbox } from "e2b";
import { logger } from "../../lib/logger";
import {
  runSteps,
  SANDBOX_TIMEOUT_MS,
  type SandboxResult,
  type SandboxRunInput,
  type SandboxRunner,
  type SandboxSession,
} from "./runner";

const REPO = "/home/user/repo";

/** The parts of an E2B sandbox Hotfix uses (a fake stands in for it in tests). */
export interface E2BSandbox {
  files: { write(path: string, data: string | ArrayBuffer): Promise<unknown> };
  commands: {
    run(
      cmd: string,
      opts: { cwd?: string; timeoutMs?: number; envs?: Record<string, string> },
    ): Promise<{ exitCode: number; stdout: string; stderr: string }>;
  };
  updateNetwork(opts: { denyOut: string[] }): Promise<unknown>;
  kill(): Promise<unknown>;
}

const createE2B = (apiKey: string): Promise<E2BSandbox> =>
  Sandbox.create({
    apiKey,
    timeoutMs: SANDBOX_TIMEOUT_MS + 60_000,
    allowInternetAccess: true,
    metadata: { purpose: "hotfix-check" },
  });

/**
 * A fresh E2B micro-VM per run, with the user's own E2B key.
 *  - Only the repo archive (plus the patch and regression test) goes in: no Hotfix secrets,
 *    tokens or env vars.
 *  - Network is on for `install`, then cut before build and tests.
 *  - The VM is destroyed afterwards, whatever happens.
 */
export class E2BRunner implements SandboxRunner {
  readonly name = "E2B";
  constructor(
    private readonly apiKey: string,
    private readonly create: (apiKey: string) => Promise<E2BSandbox> = createE2B,
  ) {}

  async run(input: SandboxRunInput): Promise<SandboxResult> {
    const started = Date.now();
    const deadline = started + SANDBOX_TIMEOUT_MS;
    let sbx: E2BSandbox | null = null;
    try {
      sbx = await this.create(this.apiKey);
      const box = sbx;
      await box.files.write("/tmp/repo.tgz", input.tarball);
      await box.commands.run(
        `mkdir -p ${REPO} && tar xzf /tmp/repo.tgz -C ${REPO} --strip-components=1 && rm /tmp/repo.tgz`,
        { timeoutMs: 60_000 },
      );
      const session: SandboxSession = {
        writeFile: async (path, content) => {
          await box.files.write(`${REPO}/${path}`, content);
        },
        disableNetwork: async () => {
          await box.updateNetwork({ denyOut: ["0.0.0.0/0"] });
        },
        exec: async (command, timeoutMs) => {
          try {
            const r = await box.commands.run(command, {
              cwd: REPO,
              timeoutMs,
              envs: { CI: "true" },
            });
            return { exitCode: r.exitCode, output: `${r.stdout}\n${r.stderr}` };
          } catch (err) {
            if (!(err instanceof CommandExitError)) throw err;
            return { exitCode: err.exitCode, output: `${err.stdout}\n${err.stderr}` };
          }
        },
      };
      const { status, steps } = await runSteps(session, input, deadline);
      return { status, steps, durationMs: Date.now() - started };
    } catch (err) {
      logger.warn("sandbox run failed", { err });
      return {
        status: "error",
        steps: [],
        error: (err as Error).message?.slice(0, 300) ?? String(err),
        durationMs: Date.now() - started,
      };
    } finally {
      await sbx?.kill().catch(() => {});
    }
  }
}
