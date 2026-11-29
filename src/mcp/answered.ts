import type { CallToolResult } from "@modelcontextprotocol/server"
import { CliError } from "@wirecat/cli-base"
import type { StepInput } from "@wirecat/cli-base/standards"
import { agentJson, judgedAnswer, sealed } from "@wirecat/cli-core"

export const DEFAULT_OUTPUT_BYTES = 4 * 1024 * 1024

/**
 * cli-core's `answered` (src/mcp/tool.ts), the one function every MCP server of cli-core answers through, with the
 * same signature and the same refusal. cli-core 3.0.0 does not export it; when it does, this file goes and the
 * server imports it from `@wirecat/cli-core/mcp`.
 */
export const answered = (
  answer: object,
  maxBytes = DEFAULT_OUTPUT_BYTES,
  targets?: NonNullable<StepInput["targets"]>,
): CallToolResult => {
  const body = JSON.parse(agentJson(sealed(targets ? judgedAnswer(answer, targets) : answer))) as Record<
    string,
    unknown
  >
  const result: CallToolResult = { content: [{ type: "text", text: JSON.stringify(body) }], structuredContent: body }
  if (maxBytes !== 0 && Buffer.byteLength(JSON.stringify(result.content)) > maxBytes)
    throw new CliError(
      "invalid_response",
      "tool output exceeds its byte limit — reduce limit or use a narrower request",
      {
        reason: "output.too-large",
        max_bytes: maxBytes,
        retryable: false,
      },
    )
  return result
}
