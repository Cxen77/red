const enabled = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (code: string) => (s: string) => (enabled ? `\x1b[${code}m${s}\x1b[0m` : s);

export const c = {
  dim: wrap("2"),
  bold: wrap("1"),
  red: wrap("31"),
  green: wrap("32"),
  yellow: wrap("33"),
  cyan: wrap("36"),
  mint: (s: string) => (enabled ? `\x1b[38;2;62;235;163m${s}\x1b[0m` : s),
};

/** All CLI chatter goes to stderr so stdout stays exactly the wrapped program's output. */
export function say(msg: string) {
  process.stderr.write(`${c.mint("hotfix ▸")} ${msg}\n`);
}

export function warn(msg: string) {
  process.stderr.write(`${c.yellow("hotfix ▸")} ${msg}\n`);
}

export function fail(msg: string, code = 1): never {
  process.stderr.write(`${c.red("hotfix ✖")} ${msg}\n`);
  process.exit(code);
}
