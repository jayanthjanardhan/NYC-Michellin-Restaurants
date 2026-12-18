import { spawnSync } from "node:child_process";

export type ProcResult = { readonly code: number; readonly output: string };

export type ProcOptions = {
  readonly cwd: string;
  readonly env?: Record<string, string>;
  readonly timeoutMs?: number;
};

// Runs a command and returns its exit code with stdout and stderr together.
// A non-zero exit is an answer here (a test run that failed), not an error.
export const proc = (
  command: string,
  args: readonly string[],
  { cwd, env = {}, timeoutMs = 10 * 60 * 1000 }: ProcOptions
): ProcResult => {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    timeout: timeoutMs,
  });
  if (result.error) throw result.error;
  return {
    code: result.status ?? 1,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
};

// Runs a command the harness itself depends on; any failure stops the case.
export const must = (
  command: string,
  args: readonly string[],
  options: ProcOptions
): string => {
  const { code, output } = proc(command, args, options);
  if (code !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited ${code}:\n${output}`);
  }
  return output;
};
