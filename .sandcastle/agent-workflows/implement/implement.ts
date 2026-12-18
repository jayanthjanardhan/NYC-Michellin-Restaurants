import { claudeAgent } from "../shared/common";
import { implementStage } from "./stage";

// The workflow's entry point. The agent edits files and commits them itself,
// so the repo's pre-commit hook runs on its work and it has to fix whatever
// the hook rejects. It does not push or open the PR, and it holds no GitHub
// token to do either — the workflow steps after this one do, where you can
// read them. It passes /tmp as the stage's ioDir; stage.ts names the files.
await implementStage({ agent: claudeAgent(), ioDir: "/tmp" });
