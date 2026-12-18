import { z } from "zod";
import { tool } from "@langchain/core/tools";
import { createComment, getTicketComments } from "@/services/comment.service";
import { getTicketActivity } from "@/services/activity.service";
import type { AgentContext } from "../middleware/auth-context";
import { toolFailure, toolSuccess } from "../utils/errors";
import { resolveUserTicket } from "./resolvers";
import type { AgentToolRegistration } from "./types";

export function buildCommentTools(ctx: AgentContext): AgentToolRegistration[] {
  const getCommentsTool = tool(
    async ({ ticketIdentifier, projectIdentifier }) => {
      const resolved = await resolveUserTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) {
        return JSON.stringify(
          toolFailure(resolved.error, "NOT_FOUND", {
            candidates: resolved.candidates,
          })
        );
      }

      const res = await getTicketComments(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId
      );
      if ("error" in res) {
        return JSON.stringify(toolFailure(res.error ?? "Failed.", "FORBIDDEN"));
      }

      return JSON.stringify(
        toolSuccess(
          `Loaded ${res.comments.length} comment(s) on ${resolved.ticket.key}.`,
          {
            ticketKey: resolved.ticket.key,
            comments: res.comments,
          },
          "comments"
        )
      );
    },
    {
      name: "get_ticket_comments",
      description: "Read all comments on a ticket.",
      schema: z.object({
        ticketIdentifier: z.string().min(1).describe("Ticket key (e.g. BV-12), title, or ID."),
        projectIdentifier: z.string().optional(),
      }),
    }
  );

  const getActivityTool = tool(
    async ({ ticketIdentifier, projectIdentifier }) => {
      const resolved = await resolveUserTicket(
        ctx,
        ticketIdentifier,
        projectIdentifier
      );
      if ("error" in resolved) {
        return JSON.stringify(
          toolFailure(resolved.error, "NOT_FOUND", {
            candidates: resolved.candidates,
          })
        );
      }

      const res = await getTicketActivity(
        resolved.ticket.projectId,
        resolved.ticket.id,
        ctx.userId
      );
      if ("error" in res) {
        return JSON.stringify(toolFailure(res.error ?? "Failed.", "FORBIDDEN"));
      }

      return JSON.stringify(
        toolSuccess(
          `Loaded ${res.activities.length} activity entry(ies) for ${resolved.ticket.key}.`,
          {
            ticketKey: resolved.ticket.key,
            activities: res.activities,
          },
          "activities"
        )
      );
    },
    {
      name: "get_ticket_activity",
      description: "Read audit/activity timeline entries for a specific ticket.",
      schema: z.object({
        ticketIdentifier: z.string().min(1),
        projectIdentifier: z.string().optional(),
      }),
    }
  );

  const addCommentArgsSchema = z.object({
    ticketIdentifier: z.string().min(1).describe("Ticket key (e.g. BV-12) or ID."),
    projectIdentifier: z.string().optional(),
    content: z.string().trim().min(1).max(2000).describe("Comment text to post."),
  });

  const addCommentTool = tool(
    async () =>
      JSON.stringify(
        toolFailure(
          "Approval workflow must execute add_ticket_comment.",
          "CONFLICT"
        )
      ),
    {
      name: "add_ticket_comment",
      description:
        "Add a new comment to a ticket. Requires user confirmation before posting.",
      schema: addCommentArgsSchema,
    }
  );

  return [
    { tool: getCommentsTool, requiresApproval: false },
    { tool: getActivityTool, requiresApproval: false },
    {
      tool: addCommentTool,
      requiresApproval: true,
      describeApproval: async (rawArgs) => {
        const parsed = addCommentArgsSchema.safeParse(rawArgs);
        if (!parsed.success) {
          return {
            allowed: false,
            errorMessage: parsed.error.issues.map((i) => i.message).join("; "),
            actionLabel: "Add Comment",
            targetSummary: "Invalid arguments",
          };
        }
        const resolved = await resolveUserTicket(
          ctx,
          parsed.data.ticketIdentifier,
          parsed.data.projectIdentifier
        );
        if ("error" in resolved) {
          return {
            allowed: false,
            errorMessage: resolved.error,
            actionLabel: "Add Comment",
            targetSummary: parsed.data.ticketIdentifier,
          };
        }
        return {
          allowed: true,
          actionLabel: `Add Comment to ${resolved.ticket.key}`,
          targetSummary: `${resolved.ticket.key} (${resolved.ticket.title}): "${parsed.data.content}"`,
          sanitizedArgs: {
            projectId: resolved.ticket.projectId,
            ticketId: resolved.ticket.id,
            ticketKey: resolved.ticket.key,
            content: parsed.data.content,
          },
        };
      },
      executeAuthorized: async (sanitized) => {
        const { projectId, ticketId, ticketKey, content } = sanitized as {
          projectId: string;
          ticketId: string;
          ticketKey: string;
          content: string;
        };
        const res = await createComment(projectId, ticketId, ctx.userId, content);
        if ("error" in res) {
          return toolFailure(res.error ?? "Failed to post comment.", "FORBIDDEN");
        }
        return toolSuccess(
          `Comment added to ${ticketKey}.`,
          { ticketKey, comment: res.comment },
          "comments"
        );
      },
    },
  ];
}
