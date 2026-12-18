// API-equivalent prices, in USD per million tokens. The factory runs on the
// subscription, so nothing is billed: these figures say what the same tokens
// would cost on the API, which is what makes runs comparable.
//
// Source: https://platform.claude.com/docs/en/about-claude/pricing, read on
// the date below. Global (default) inference, standard speed, no batch.
export const PRICES_AS_OF = "2026-12-18";

export type Price = {
  readonly input: number;
  readonly cacheWrite5m: number;
  readonly cacheWrite1h: number;
  readonly cacheRead: number;
  readonly output: number;
};

const PRICES: Readonly<Record<string, Price>> = {
  "claude-opus-5-5": { input: 4, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, output: 20 },
  "claude-sonnet-5-5": { input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1, output: 10 },
};

export type Tokens = {
  readonly input: number;
  readonly cacheWrite5m: number;
  readonly cacheWrite1h: number;
  readonly cacheRead: number;
  readonly output: number;
};

export const NO_TOKENS: Tokens = { input: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 };

/** Every token, of every kind: what "tokens" means in a summary. */
export const totalTokens = (t: Tokens): number => t.input + t.cacheWrite5m + t.cacheWrite1h + t.cacheRead + t.output;

export const addTokens = (a: Tokens, b: Tokens): Tokens => ({
  input: a.input + b.input,
  cacheWrite5m: a.cacheWrite5m + b.cacheWrite5m,
  cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h,
  cacheRead: a.cacheRead + b.cacheRead,
  output: a.output + b.output,
});

/** The four-way split the scoreboard reports: both cache writes together. */
export const fourWay = (t: Tokens) => ({
  input: t.input,
  cacheWrite: t.cacheWrite5m + t.cacheWrite1h,
  cacheRead: t.cacheRead,
  output: t.output,
});

/** The model's price, or undefined when the table has no row for it. */
export const priceOf = (model: string): Price | undefined => {
  // Session files may carry a dated or suffixed id, e.g. "claude-opus-5-5[1m]".
  const key = Object.keys(PRICES).find((m) => model === m || model.startsWith(`${m}-`) || model.startsWith(`${m}[`));
  return key === undefined ? undefined : PRICES[key];
};

export const dollars = (price: Price, t: Tokens): number =>
  (t.input * price.input +
    t.cacheWrite5m * price.cacheWrite5m +
    t.cacheWrite1h * price.cacheWrite1h +
    t.cacheRead * price.cacheRead +
    t.output * price.output) /
  1_000_000;
