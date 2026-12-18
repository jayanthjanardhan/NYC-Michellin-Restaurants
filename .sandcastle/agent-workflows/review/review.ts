import { claudeAgent, required, writeJson } from "../shared/common";
import { reviewStage } from "./stage";

// The workflow's entry point. The agent fixes and commits, writes the verdict
// file, and hands back the findings it left. The workflow pushes the commits,
// posts the verdict and the inline comments, and marks the PR ready. The spec
// is /tmp/review-spec.md and the verdict comes back as /tmp/review-verdict.md.
const { comments, headSha } = await reviewStage({
  agent: claudeAgent(),
  ioDir: "/tmp",
  prNumber: required("PR_NUMBER"),
  branch: required("BRANCH"),
  baseRef: required("BASE_REF"),
});

// The request body for POST /repos/{owner}/{repo}/pulls/{n}/reviews.
writeJson("review-comments.json", {
  commit_id: headSha,
  event: "COMMENT",
  body: "The findings this review left for you, on their lines. The verdict is in its own comment.",
  comments: comments.map((comment) => ({ ...comment, side: "RIGHT" })),
});
