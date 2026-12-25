import { evaluateToolCall } from "../../.ai/hooks/pre-tool-guard.mjs";
import { runPostEditCheck } from "../../.ai/hooks/post-edit-check.mjs";
import {
  evaluateStopGate,
  parseVerdictFromText,
  recordReview,
} from "../../.ai/hooks/gate-core.mjs";

const EDIT_TOOLS = new Set(["write", "edit", "patch", "multiedit"]);

export const RepoHooksPlugin = async ({
  client,
}: {
  directory?: string;
  client?: any;
}) => {
  return {
    "tool.execute.before": async (
      input: { tool: string },
      output: { args?: Record<string, unknown> },
    ) => {
      const args = output.args ?? {};
      const result = evaluateToolCall({
        toolName: input.tool,
        command: String(args.command ?? args.CommandLine ?? args.cmd ?? ""),
        filePath: String(
          args.filePath ?? args.file_path ?? args.path ?? args.Path ?? "",
        ),
      });

      if (!result.allow) {
        throw new Error(
          result.reason || "Tool call blocked by pre-tool-guard.",
        );
      }
    },

    "tool.execute.after": async (
      input: { tool: string; args?: Record<string, unknown> },
      output?: { output?: string },
    ) => {
      if (EDIT_TOOLS.has(input.tool)) {
        const args = input.args ?? {};
        const res = runPostEditCheck({
          toolName: input.tool,
          filePath: String(
            args.filePath ?? args.file_path ?? args.path ?? args.Path ?? "",
          ),
        });

        if (!res.ok && output && typeof output.output === "string") {
          output.output += `\n[post-edit-check ${res.file}]\n- ${res.findings.join("\n- ")}`;
        }
      }

      // Automatically capture reviewer verdict from subagent ("task") calls
      if (input.tool === "task") {
        const text = typeof output?.output === "string" ? output.output : "";
        const verdict = parseVerdictFromText(text);
        if (verdict) {
          recordReview(verdict);
        }
      }
    },

    // Completion gate when the root session transitions to idle
    event: async ({
      event,
    }: {
      event: { type: string; properties?: Record<string, any> };
    }) => {
      if (event.type !== "session.idle" || !client) return;

      const sessionId =
        event.properties?.sessionID ?? event.properties?.sessionId;
      if (!sessionId) return;

      // Skip subagent/child sessions
      const session = await client.session
        .get({ path: { id: sessionId } })
        .catch(() => null);
      if (session?.data?.parentID) return;

      const result = evaluateStopGate();
      if (!result.allow) {
        await client.session.promptAsync({
          path: { id: sessionId },
          body: {
            parts: [{ type: "text", text: result.reason }],
          },
        });
      }
    },
  };
};

export default RepoHooksPlugin;
