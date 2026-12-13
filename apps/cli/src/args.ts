export interface ParsedArgs {
  command: string | undefined;
  flags: Record<string, string | boolean>;
  positionals: string[];
  /** Everything after `--` (the command to wrap). */
  rest: string[];
}

/** Tiny argv parser: `--flag value`, `--flag=value`, `--bool`, `--no-bool`, and `--` passthrough. */
export function parseArgs(argv: string[], booleanFlags: string[] = []): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  let rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--") {
      rest = argv.slice(i + 1);
      break;
    }
    if (arg.startsWith("--")) {
      const [key, inline] = arg.slice(2).split(/=(.*)/s);
      if (key!.startsWith("no-")) {
        flags[key!.slice(3)] = false;
      } else if (inline !== undefined) {
        flags[key!] = inline;
      } else if (
        booleanFlags.includes(key!) ||
        argv[i + 1] === undefined ||
        argv[i + 1]!.startsWith("-")
      ) {
        flags[key!] = true;
      } else {
        flags[key!] = argv[++i]!;
      }
    } else if (arg.startsWith("-") && arg.length === 2) {
      flags[arg.slice(1)] = true;
    } else {
      positionals.push(arg);
    }
  }
  return { command: positionals.shift(), flags, positionals, rest };
}

export function str(flags: ParsedArgs["flags"], key: string): string | undefined {
  const v = flags[key];
  return typeof v === "string" ? v : undefined;
}
