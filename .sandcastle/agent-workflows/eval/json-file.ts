import * as fs from "node:fs";
import { z } from "zod/v4";

/**
 * A JSON file, parsed with `schema`. Throws `fail(message)` when it is not
 * JSON or doesn't match, each message starting with `name`.
 */
export const readJsonFile = <S extends z.ZodType>(
  file: string,
  schema: S,
  { name = file, fail = (message: string) => new Error(message) }: { name?: string; fail?: (message: string) => Error } = {}
): z.infer<S> => {
  let json: unknown;
  try {
    json = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw fail(`${name} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw fail(`${name}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
};
