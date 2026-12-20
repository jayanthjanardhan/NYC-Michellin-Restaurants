import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import { fakeAgent } from "./fake-agent";
import { CHECKLIST, FAKE_MODELS, makeImplementEvals, REPO } from "./fixture";
import { REPORT_FILE } from "./report";
import { runImplementSet } from "./run";
import { readCaseTimelines, readTimeline } from "./timeline";
import { sessionDirFor } from "./trace";

// Session timelines: each turn's time, tokens and tool calls, sub-agents
// nested under the call that started them, the extraction pass on its own.

process.env.UV_OFFLINE = "1";

const at = (s: number) => new Date(Date.UTC(2026, 11, 18, 12, 0, s)).toISOString();
const usage = (tokens: number) => ({ input_tokens: tokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 });

const line = (entry: unknown) => JSON.stringify(entry);
const prompt = (text: string, s: number) => line({ type: "user", timestamp: at(s), message: { role: "user", content: text } });
/** One response, logged once per block as Claude Code does. A block given
 *  as [seconds, block] is logged at its own time; the rest at `s`. */
const response = (id: string, s: number, tokens: number, blocks: unknown[]) =>
  blocks.map((block) => {
    const [when, content] = Array.isArray(block) ? block : [s, block];
    return line({ type: "assistant", timestamp: at(when), message: { id, model: "claude-opus-5-5", usage: usage(tokens), content: [content] } });
  });
const bash = (id: string, command: string) => ({ type: "tool_use", id, name: "Bash", input: { command } });
const result = (s: number, id: string, content: string, isError = false) =>
  line({ type: "user", timestamp: at(s), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] } });

const session = [
  prompt("Do the ticket.", 0),
  // The text comes at 1s; the tool calls finish streaming at 3s.
  ...response("m1", 3, 1000, [[1, { type: "text", text: "Looking." }], bash("tu1", "git status"), { type: "tool_use", id: "tuA", name: "Agent", input: { description: "Explore" } }]),
  result(4, "tu1", "x".repeat(2000)),
  result(9, "tuA", [{ type: "text", text: "Found it." }].map((b) => b.text).join("")),
  ...response("m2", 11, 1500, [bash("tu2", "uv run pytest")]),
  result(12, "tu2", "1 failed", true),
  ...response("m3", 14, 1600, [{ type: "text", text: "Done." }]),
  // The extraction pass: the same session, resumed.
  prompt("Write the JSON.", 20),
  ...response("m4", 22, 1700, [{ type: "text", text: "<result>{}</result>" }]),
];
const subagent = [prompt("Explore", 4), ...response("s1", 6, 300, [bash("tuS", "ls")]), result(7, "tuS", "README.md")];

const writeSessions = (dir: string) => {
  fs.mkdirSync(path.join(dir, "s1", "subagents"), { recursive: true });
  fs.writeFileSync(path.join(dir, "s1.jsonl"), `${session.join("\n")}\n`);
  fs.writeFileSync(path.join(dir, "s1", "subagents", "agent-x.jsonl"), `${subagent.join("\n")}\n`);
  fs.writeFileSync(path.join(dir, "s1", "subagents", "agent-x.meta.json"), JSON.stringify({ toolUseId: "tuA", description: "Explore the repo" }));
  fs.writeFileSync(path.join(dir, "s1", "subagents", "agent-y.jsonl"), `${subagent.join("\n")}\n`);
};

describe("eval session timelines", () => {
  test("each turn has its time, tokens and tool calls with shortened results; the extraction pass is its own session", () => {
    const timelines = readTimeline(session.join("\n"), { sessionId: "s1", file: "x.jsonl", kind: "session" });
    assert.deepEqual(
      timelines.map((t) => [t.kind, t.turns.length]),
      [
        ["session", 3],
        ["extraction", 1],
      ]
    );
    const [run] = timelines;
    const [first, second] = run?.turns ?? [];
    assert.equal(first?.ms, 3000, "from the prompt to the response's last block, not its first");
    assert.equal(first?.tokens, 1000, "one response, counted once");
    assert.equal(first?.text, "Looking.");
    assert.deepEqual(
      first?.calls.map((c) => [c.name, c.input]),
      [
        ["Bash", "git status"],
        ["Agent", '{"description":"Explore"}'],
      ]
    );
    assert.ok((first?.calls[0]?.result?.length ?? 0) <= 400, "results are shortened");
    assert.equal(second?.ms, 2000, "from the last tool result to the response");
    assert.equal(second?.calls[0]?.isError, true);
    assert.equal(run?.tokens, 4100);
    assert.equal(run?.modelMs, 7000, "the turns' time added up: 3s + 2s + 2s");
    assert.equal(run?.elapsedMs, 14_000, "first entry to last, tools and sub-agents included");
    assert.equal(timelines[1]?.elapsedMs, 2000);
  });

  test("a resumed sub-agent is labelled resumed: only the stage's second segment is the extraction pass", () => {
    const timelines = readTimeline([...subagent, prompt("Carry on", 8), ...response("s2", 9, 100, [{ type: "text", text: "Ok." }])].join("\n"), {
      sessionId: "agent-x",
      file: "x.jsonl",
      kind: "subagent",
    });
    assert.deepEqual(
      timelines.map((t) => t.kind),
      ["subagent", "resumed"]
    );
  });

  test("an unattached sub-agent keeps its own sub-agents; a broken meta file says what's wrong", () => {
    const runDir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-timeline-"));
    const dir = path.join(runDir, "cases", "c1", "sessions");
    writeSessions(dir);
    const subs = path.join(dir, "s1", "subagents");
    // agent-y has no meta file, and its call tuY starts agent-z; agent-w's meta is corrupt.
    const y = [prompt("Look around", 4), ...response("y1", 6, 300, [{ type: "tool_use", id: "tuY", name: "Agent", input: {} }]), result(8, "tuY", "Seen.")];
    fs.writeFileSync(path.join(subs, "agent-y.jsonl"), `${y.join("\n")}\n`);
    fs.writeFileSync(path.join(subs, "agent-z.jsonl"), `${[prompt("Look", 6), ...response("z1", 7, 50, [{ type: "text", text: "Seen." }])].join("\n")}\n`);
    fs.writeFileSync(path.join(subs, "agent-z.meta.json"), JSON.stringify({ toolUseId: "tuY" }));
    fs.writeFileSync(path.join(subs, "agent-w.jsonl"), `${subagent.join("\n")}\n`);
    fs.writeFileSync(path.join(subs, "agent-w.meta.json"), "{ not json");
    const { unattached } = readCaseTimelines(path.join(runDir, "cases", "c1"), "sessions", runDir);
    assert.deepEqual(
      unattached.map((s) => [s.sessionId, s.problem?.split(":")[0]]),
      [
        ["agent-w", "agent-w.meta.json is not JSON"],
        ["agent-y", "no agent-y.meta.json"],
      ]
    );
    const nested = unattached.find((s) => s.sessionId === "agent-y");
    assert.deepEqual(
      nested?.turns[0]?.calls[0]?.subagents.map((s) => s.sessionId),
      ["agent-z"]
    );
  });

  test("a sub-agent sits under the call that started it; one with no call is listed apart", () => {
    const runDir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-timeline-"));
    const caseDir = path.join(runDir, "cases", "c1");
    writeSessions(path.join(caseDir, "sessions"));
    const { sessions, unattached } = readCaseTimelines(caseDir, "sessions", runDir);
    const call = sessions[0]?.turns[0]?.calls.find((c) => c.id === "tuA");
    assert.deepEqual(
      call?.subagents.map((s) => [s.kind, s.description, s.file]),
      [["subagent", "Explore the repo", "cases/c1/sessions/s1/subagents/agent-x.jsonl"]]
    );
    assert.deepEqual(
      unattached.map((s) => s.sessionId),
      ["agent-y"]
    );
    assert.equal(sessions[0]?.file, "cases/c1/sessions/s1.jsonl");
  });

  test("the report's drill-down lists the sessions, expands each into turns, and links its raw file", async () => {
    const evalsDir = makeImplementEvals({ "joo-ok-offline": {} });
    const projectsDir = path.join(evalsDir, "claude-projects");
    const { runDir } = await runImplementSet({
      sourceRepo: REPO,
      evalsDir,
      runsDir: path.join(evalsDir, "runs"),
      agent: fakeAgent((p) => {
        const clone = path.join(path.dirname(/Your ticket is (\S+)\/ticket\.md/.exec(p)?.[1] ?? ""), "repo");
        writeSessions(sessionDirFor(projectsDir, clone));
        return "true";
      }),
      judge: fakeAgent(() => ({
        result: `<verdict>${JSON.stringify({ items: CHECKLIST.map((_, i) => ({ n: i + 1, met: false, reason: "No." })) })}</verdict>`,
      })),
      log: () => {},
      projectsDir,
      models: FAKE_MODELS,
    });
    const html = fs.readFileSync(path.join(runDir, REPORT_FILE), "utf8");
    const drill = /<article id="case-joo-ok-offline">([\s\S]*?)<\/article>/.exec(html)?.[1] ?? "";
    assert.match(drill, /<summary>session <code>s1<\/code> · 3 turns · 4,100 tokens · model 7\.0s of 14\.0s elapsed · <a href="cases\/joo-ok-offline\/sessions\/s1\.jsonl">raw file<\/a>/);
    assert.match(drill, /<summary>extraction pass <code>s1<\/code> · 1 turns/);
    assert.match(drill, /<code class="tool">Agent<\/code>[\s\S]*?<summary>sub-agent: Explore the repo <code>agent-x<\/code>/, "nested under its call");
    assert.match(drill, /Sub-agents with no call to nest under:[\s\S]*agent-y/);
    assert.match(drill, /<span class="turn-meta">model 3\.0s · 1,000 tokens<\/span>/);
    assert.ok(fs.existsSync(path.join(runDir, "cases", "joo-ok-offline", "sessions", "s1.jsonl")), "the link resolves");
  });
});
