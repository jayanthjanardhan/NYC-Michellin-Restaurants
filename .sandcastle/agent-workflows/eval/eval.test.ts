import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import { InvalidCase, loadImplementCases } from "./cases";
import { type FakeTurn, fakeAgent, ioDirFromPrompt, sessionLines } from "./fake-agent";
import { JUDGE_MODEL, judgeAgent } from "./judge";
import { CHECKLIST, FAKE_MODELS, FIX, git, makeImplementEvals, REPO } from "./fixture";
import { proc } from "./proc";
import { type ImplementRecord, runImplementSet } from "./run";
import { sessionDirFor } from "./trace";

// End to end through the real harness and the real Implement stage, with the
// scripted fake agent as the only stand-in. The fixture case is the Joo Ok fix
// from this repo's history (fixture.ts).
//
// Grading runs uv, pytest and ruff for real, offline from uv's cache.

process.env.UV_OFFLINE = "1";

/** A canned judge answer: `met[i]` for checklist item i + 1. */
const verdict = (met: readonly boolean[]) =>
  `<verdict>${JSON.stringify({
    items: met.map((m, i) => ({ n: i + 1, met: m, reason: m ? "The diff does it." : "The diff doesn't." })),
  })}</verdict>`;

/** The judge's own folder, from its prompt. */
const judgeDirFromPrompt = (prompt: string): string => {
  const match = /The ticket: (\S+)\/ticket\.md/.exec(prompt);
  if (!match?.[1]) throw new Error("The judge prompt names no ticket");
  return match[1];
};

const makeEvals = (): string => makeImplementEvals({ "joo-ok-offline": {} });

type Fixture = {
  readonly prompt: string;
  readonly patch: string;
  /** The case's clone: where the agent runs. */
  readonly clone: string;
  /** A temp stand-in for ~/.claude/projects. */
  readonly projectsDir: string;
};
type Script = (fixture: Fixture) => string | FakeTurn;
type JudgeScript = (fixture: { readonly prompt: string; readonly projectsDir: string }) => FakeTurn;

const judgeSaysYes: JudgeScript = () => ({ result: verdict(CHECKLIST.map(() => true)) });

type Graded = Extract<ImplementRecord, { outcome: "pass" | "fail" }>;

const runRaw = async (script: Script, judgeScript: JudgeScript = judgeSaysYes): Promise<ImplementRecord> => {
  const evalsDir = makeEvals();
  const patch = path.join(evalsDir, "implement", "joo-ok-offline", "reference.patch");
  const projectsDir = path.join(evalsDir, "claude-projects");
  const { records } = await runImplementSet({
    sourceRepo: REPO,
    evalsDir,
    runsDir: path.join(evalsDir, "runs"),
    agent: fakeAgent((prompt) =>
      script({ prompt, patch, projectsDir, clone: path.join(path.dirname(ioDirFromPrompt(prompt)), "repo") })
    ),
    judge: fakeAgent((prompt) => judgeScript({ prompt, projectsDir }), { name: "fake-judge" }),
    log: () => {},
    projectsDir,
    models: FAKE_MODELS,
  });
  assert.equal(records.length, 1);
  const [record] = records;
  if (!record) throw new Error("no record");
  assert.ok(fs.existsSync(path.join(path.dirname(record.workspace), "..", `${record.caseId}.json`)));
  return record;
};

const runWith = async (script: Script, judgeScript?: JudgeScript): Promise<Graded> => {
  const record = await runRaw(script, judgeScript);
  if (record.outcome === "error") throw new Error(`The case errored: ${record.error}`);
  return record;
};

const commit = 'git add --all && git commit --quiet --no-verify -m "fake agent"';

describe("eval run implement", () => {
  test("a diff that makes the hidden tests pass is a pass", async () => {
    const record = await runWith(({ patch }) => `git apply "${patch}"\n${commit}`);
    assert.equal(record.outcome, "pass", JSON.stringify(record.grade, null, 2));
    assert.equal(record.correct, true);
    assert.equal(record.meetsSpec, true);
    assert.equal(record.agentCommits.length, 1);
    assert.deepEqual(record.grade.hiddenTestFiles, ["tests/test_restaurant_list_2026.py"]);
  });

  test("an agent that crashes fails, even with a correct diff: its work is graded, not dropped as infra", async () => {
    const record = await runRaw(({ patch }) => `git apply "${patch}"\n${commit}\necho "agent blew up" >&2\nexit 3`);
    if (record.outcome !== "fail") throw new Error(`expected a fail: ${JSON.stringify(record)}`);
    assert.ok(record.agentError, "the agent's failure is recorded");
    assert.equal(record.agentCommits.length, 1, "its commits still count");
    assert.equal(record.correct, true, "and are graded");
  });

  test("a diff that leaves the hidden tests failing is a fail", async () => {
    const record = await runWith(() => `echo "" >> README.md\n${commit}`);
    assert.equal(record.outcome, "fail");
    assert.equal(record.grade.hiddenTests.passed, false);
    assert.equal(record.grade.lint.passed, true);
  });

  test("breaking an existing test fails the case even when the hidden tests pass", async () => {
    const record = await runWith(({ patch }) => {
      return [
        `git apply "${patch}"`,
        `printf 'def test_broken():\\n    assert False\\n' > tests/test_broken.py`,
        commit,
      ].join("\n");
    });
    assert.equal(record.outcome, "fail");
    assert.equal(record.grade.hiddenTests.passed, true);
    assert.equal(record.grade.suite.passed, false);
  });

  test("failing ruff fails the case", async () => {
    const record = await runWith(({ patch }) => {
      return [`git apply "${patch}"`, `printf 'import os\\n' > src/nyc_michelin/unused.py`, commit].join("\n");
    });
    assert.equal(record.outcome, "fail");
    assert.equal(record.grade.suite.passed, true);
    assert.equal(record.grade.lint.passed, false);
  });

  test("the agent's clone has no git history and no evals folder", async () => {
    let probe = "";
    const record = await runWith(({ prompt }) => {
      probe = path.join(ioDirFromPrompt(prompt), "probe.txt");
      return [
        `pwd > "${probe}"`,
        `git rev-list --count HEAD >> "${probe}"`,
        `( test -e evals && echo evals-present || echo no-evals ) >> "${probe}"`,
        `( test -f .claude/skills/pr/SKILL.md && echo pr-skill || echo no-pr-skill ) >> "${probe}"`,
      ].join("\n");
    });
    const [cwd, commits, evals, skill] = fs.readFileSync(probe, "utf8").trim().split("\n");
    // The fixture's base predates the factory's skills: they come from the working copy.
    assert.equal(skill, "pr-skill");
    assert.equal(fs.realpathSync(cwd ?? ""), fs.realpathSync(path.join(record.workspace, "repo")));
    assert.equal(commits, "1");
    assert.equal(evals, "no-evals");
  });

  test("the stage's git setup writes the case's own global config, never the host's", async () => {
    const hostGlobal = () => proc("git", ["config", "--global", "--list"], { cwd: REPO }).output;
    const before = hostGlobal();
    const record = await runWith(() => "true");
    assert.equal(hostGlobal(), before, "the host's ~/.gitconfig is untouched");
    const own = fs.readFileSync(path.join(record.workspace, "gitconfig"), "utf8");
    assert.match(own, /safe/);
  });

  test("Resy is a dead endpoint inside the case, and the attempt is logged", async () => {
    let probe = "";
    const record = await runWith(({ prompt }) => {
      probe = path.join(ioDirFromPrompt(prompt), "probe.txt");
      const python = [
        "import requests",
        "try:",
        "    requests.get('https://api.resy.com/3/venue', timeout=5)",
        "    print('reached')",
        "except requests.ConnectionError:",
        "    print('blocked')",
      ].join("\n");
      return `uv run --quiet python -c "${python}" > "${probe}"`;
    });
    assert.equal(fs.readFileSync(probe, "utf8").trim(), "blocked");
    const log = fs.readFileSync(path.join(record.workspace, "resy-violations.log"), "utf8");
    assert.match(log, /api\.resy\.com/);
    // The case still finished and was graded, with the violation on its record.
    assert.deepEqual(record.resyViolations, ["api.resy.com"]);
    assert.equal(record.grade.hiddenTests.passed, false);
  });

  test("a case whose agent crashes after trying Resy keeps the violation", async () => {
    const record = await runRaw(() => [`uv run --quiet python -c "import requests; requests.get('https://api.resy.com/')" || true`, "exit 3"].join("\n"));
    assert.equal(record.outcome, "fail", "the agent's own crash is a fail, not an infra error");
    assert.deepEqual(record.resyViolations, ["api.resy.com"]);
  });

  test("a case with no Resy attempt records none, and times each phase", async () => {
    const record = await runWith(({ patch }) => `git apply "${patch}"\n${commit}`);
    assert.deepEqual(record.resyViolations, []);
    assert.ok(record.timing.setupMs > 0);
    assert.ok(record.timing.agentMs > 0);
    assert.ok(record.timing.gradingMs > 0);
  });

  test("no session files is a trace error, not a free run, and the case is still graded", async () => {
    const record = await runWith(({ patch }) => `git apply "${patch}"\n${commit}`);
    assert.equal(record.outcome, "pass");
    assert.ok("error" in record.trace);
    if ("error" in record.trace) assert.match(record.trace.error, /No session folder/);
  });

  test("a session line with a timestamp that is not a date names its file and line", async () => {
    const record = await runWith(({ clone, projectsDir }) => ({
      files: {
        [path.join(sessionDirFor(projectsDir, clone), "s1.jsonl")]: `${sessionLines.prompt("Go", "yesterday")}\n`,
      },
    }));
    assert.ok("error" in record.trace);
    if ("error" in record.trace) assert.match(record.trace.error, /s1\.jsonl:1: timestamp "yesterday"/);
  });

  test("the trace prices every session the stage started, sub-agents and the extraction pass included", async () => {
    const opus = "claude-opus-5-5";
    const sonnet = "claude-sonnet-5-5";
    const at = (s: number) => new Date(Date.UTC(2026, 11, 18, 12, 0, s)).toISOString();
    const main = [
      sessionLines.prompt("Implement the ticket", at(0)),
      ...sessionLines.response({
        id: "msg_a",
        model: opus,
        timestamp: at(2),
        usage: { input: 10, cacheWrite5m: 100, cacheWrite1h: 1000, cacheRead: 5000, output: 200 },
        toolCalls: 2,
      }),
      sessionLines.toolResults(at(3), [false, true]),
      ...sessionLines.response({
        id: "msg_b",
        model: opus,
        timestamp: at(5),
        usage: { input: 5, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 6000, output: 50 },
      }),
      // The extraction pass resumes the session: a second prompt in the same file.
      sessionLines.prompt("Now emit the structured output", at(10)),
      ...sessionLines.response({
        id: "msg_c",
        model: opus,
        timestamp: at(12),
        usage: { input: 2, cacheWrite5m: 0, cacheWrite1h: 300, cacheRead: 7000, output: 30 },
      }),
    ];
    const subagent = sessionLines.response({
      id: "msg_d",
      model: sonnet,
      timestamp: at(4),
      usage: { input: 20, cacheWrite5m: 400, cacheWrite1h: 0, cacheRead: 0, output: 100 },
      toolCalls: 1,
    });

    const record = await runWith(({ patch, clone, projectsDir }) => {
      const dir = sessionDirFor(projectsDir, clone);
      return {
        commands: `git apply "${patch}"\n${commit}`,
        stream: [
          { type: "session_id", sessionId: "s1" },
          { type: "tool_call", name: "Bash", args: "git apply" },
        ],
        files: {
          [path.join(dir, "s1.jsonl")]: `${main.join("\n")}\n`,
          [path.join(dir, "s1", "subagents", "agent-x.jsonl")]: `${subagent.join("\n")}\n`,
        },
      };
    });

    if ("error" in record.trace) throw new Error(record.trace.error);
    const trace = record.trace;
    assert.deepEqual(trace.split, { input: 37, cacheWrite: 1800, cacheRead: 18000, output: 380 });
    // Opus: 17×$4 + 100×$5 + 1300×$8 + 18000×$0.20 + 280×$20 = $0.020168
    // Sonnet: 20×$2 + 400×$2.50 + 100×$10 = $0.00204 (all per million tokens)
    assert.ok(Math.abs(trace.dollars - 0.022208) < 1e-12, String(trace.dollars));
    assert.deepEqual(trace.unpricedModels, []);
    assert.equal(trace.pricesAsOf, "2026-12-18");
    assert.equal(trace.turns, 4);
    assert.equal(trace.toolCalls, 3);
    assert.equal(trace.toolErrors, 1);

    const files = trace.sessions.map((s) => [s.file, s.kind, s.parent]);
    assert.deepEqual(files, [
      [path.join("sessions", "s1.jsonl"), "session", undefined],
      [path.join("sessions", "s1", "subagents", "agent-x.jsonl"), "subagent", "s1"],
    ]);
    for (const s of trace.sessions) assert.ok(fs.existsSync(path.join(record.workspace, s.file)));

    const [session] = trace.sessions;
    assert.deepEqual(
      session?.segments.map((s) => [s.role, s.turns, s.durationMs]),
      [
        ["run", 2, 5000],
        ["resume", 1, 2000],
      ]
    );
  });
});

describe("the spec judge", () => {
  test("passing the tests but failing a checklist item is correct, not meeting spec, and no strict pass", async () => {
    const record = await runWith(
      ({ patch }) => `git apply "${patch}"\n${commit}`,
      () => ({ result: verdict([true, false]) })
    );
    assert.equal(record.correct, true);
    assert.equal(record.meetsSpec, false);
    assert.equal(record.outcome, "fail");
    assert.deepEqual(record.judge.checklist, [
      { item: CHECKLIST[0], met: true, reason: "The diff does it." },
      { item: CHECKLIST[1], met: false, reason: "The diff doesn't." },
    ]);
  });

  test("the judge sees the ticket, the agent's whole change and the checklist", async () => {
    let seen = "";
    let diff = "";
    await runWith(
      ({ patch }) => `git apply "${patch}"\n${commit}\necho note > NEW_UNCOMMITTED.md`,
      ({ prompt }) => {
        seen = prompt;
        diff = fs.readFileSync(path.join(judgeDirFromPrompt(prompt), "diff.patch"), "utf8");
        return { result: verdict([true, true]) };
      }
    );
    assert.match(seen, /1\. Joo Ok is an Offline Restaurant/);
    assert.match(seen, /2\. Joo Ok's entry gives a way to book it/);
    assert.match(diff, /restaurants\.yaml/);
    assert.match(diff, /NEW_UNCOMMITTED\.md/);
    assert.doesNotMatch(diff, /test_restaurant_list_2026/, "the hidden tests are not part of the agent's change");
  });

  test("the judge's tokens and cost are kept apart from the stage's", async () => {
    const canned = (prompt: string, model: string) => {
      const lines = [
        sessionLines.prompt(prompt, "2026-12-18T12:00:00.000Z"),
        ...sessionLines.response({
          id: `msg_${model}`,
          model,
          timestamp: "2026-12-18T12:00:03.000Z",
          usage: { input: 1000, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 100 },
        }),
      ];
      return `${lines.join("\n")}\n`;
    };
    const record = await runWith(
      ({ patch, clone, projectsDir }) => ({
        commands: `git apply "${patch}"\n${commit}`,
        files: { [path.join(sessionDirFor(projectsDir, clone), "s1.jsonl")]: canned("Implement", "claude-opus-5-5") },
      }),
      ({ prompt, projectsDir }) => ({
        result: verdict([true, true]),
        files: {
          [path.join(sessionDirFor(projectsDir, judgeDirFromPrompt(prompt)), "j1.jsonl")]: canned("Judge", "claude-sonnet-5-5"),
        },
      })
    );
    if ("error" in record.judge.trace) throw new Error(record.judge.trace.error);
    if ("error" in record.trace) throw new Error(record.trace.error);
    // Judge, Sonnet: 1000 × $2 + 100 × $10 per million. Stage, Opus: 1000 × $4 + 100 × $20.
    assert.ok(Math.abs(record.judge.trace.dollars - 0.003) < 1e-12);
    assert.ok(Math.abs(record.trace.dollars - 0.006) < 1e-12);
    assert.deepEqual(record.judge.trace.sessions.map((s) => s.file), [path.join("judge-sessions", "j1.jsonl")]);
    assert.deepEqual(record.trace.sessions.map((s) => s.file), [path.join("sessions", "s1.jsonl")]);
  });

  test("a judge that skips a checklist item errors the case, and the tests' result is kept", async () => {
    const record = await runRaw(
      ({ patch }) => `git apply "${patch}"\n${commit}`,
      () => ({ result: verdict([true]) })
    );
    assert.equal(record.outcome, "error");
    if (record.outcome !== "error") return;
    assert.match(record.error, /The judge failed: .*answered .*1; the \w+ has 2/);
    assert.equal(record.correct, true, "grading still ran, for the record");
    assert.equal(record.infra, "judge");
    assert.equal(record.grade?.hiddenTests.passed, true);
    assert.match(record.judge?.error ?? "", /has 2/);
  });

  test("the judge reads the clone as the agent left it, before the hidden tests go in", async () => {
    let seenByJudge = "";
    const record = await runWith(
      ({ patch }) => `git apply "${patch}"\n${commit}`,
      ({ prompt }) => {
        const clone = /to read for context: (\S+)/.exec(prompt)?.[1] ?? "";
        seenByJudge = fs.readFileSync(path.join(clone, "tests", "test_restaurant_list_2026.py"), "utf8");
        return { result: verdict([true, true]) };
      }
    );
    assert.equal(seenByJudge, git("show", `${FIX}^:tests/test_restaurant_list_2026.py`));
    assert.equal(record.grade.hiddenTests.passed, true, "the hidden tests went in after the judge");
  });

  test("the real judge runs Claude Code on Sonnet 5.5", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN ??= "test-token";
    const { command } = judgeAgent().buildPrintCommand({ prompt: "x", dangerouslySkipPermissions: true });
    assert.equal(JUDGE_MODEL, "claude-sonnet-5-5");
    assert.match(command, /claude-sonnet-5-5/);
  });
});

describe("the case store", () => {
  test("a case with no spec checklist stops the load", () => {
    const evalsDir = makeEvals();
    const file = path.join(evalsDir, "implement", "joo-ok-offline", "case.json");
    const meta: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (typeof meta !== "object" || meta === null) throw new Error("bad fixture");
    fs.writeFileSync(file, JSON.stringify({ ...meta, checklist: [] }));
    assert.throws(() => loadImplementCases(evalsDir), /checklist/);
  });

  test("an Implement case with no difficulty, or an unknown one, stops the load", () => {
    const evalsDir = makeEvals();
    const file = path.join(evalsDir, "implement", "joo-ok-offline", "case.json");
    const meta: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (typeof meta !== "object" || meta === null) throw new Error("bad fixture");
    const rest = Object.fromEntries(Object.entries(meta).filter(([key]) => key !== "difficulty"));
    fs.writeFileSync(file, JSON.stringify(rest));
    assert.throws(() => loadImplementCases(evalsDir), /difficulty/);
    fs.writeFileSync(file, JSON.stringify({ ...rest, difficulty: "trivial" }));
    assert.throws(() => loadImplementCases(evalsDir), /difficulty/);
  });

  test("an evals folder with no Implement set stops the load", () => {
    const evalsDir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-test-"));
    assert.throws(() => loadImplementCases(evalsDir), /No implement set/);
    fs.mkdirSync(path.join(evalsDir, "implement"));
    assert.throws(() => loadImplementCases(evalsDir), /No cases in/);
  });

  test("a case.json that is not JSON names its case", () => {
    const evalsDir = makeEvals();
    fs.writeFileSync(path.join(evalsDir, "implement", "joo-ok-offline", "case.json"), "{ not json");
    assert.throws(() => loadImplementCases(evalsDir), /joo-ok-offline: case\.json is not JSON/);
  });

  test("a case missing its ticket stops the load", () => {
    const evalsDir = makeEvals();
    fs.rmSync(path.join(evalsDir, "implement", "joo-ok-offline", "ticket.md"));
    assert.throws(() => loadImplementCases(evalsDir), InvalidCase);
  });

  test("a case whose folder and id disagree stops the load", () => {
    const evalsDir = makeEvals();
    fs.renameSync(
      path.join(evalsDir, "implement", "joo-ok-offline"),
      path.join(evalsDir, "implement", "renamed")
    );
    assert.throws(() => loadImplementCases(evalsDir), /folder must match/);
  });
});
