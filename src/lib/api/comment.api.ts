import { apiFetch } from "@/lib/api-client";
import type { TicketComment } from "./types";

export const commentApi = {
  list: (projectId: string, ticketId: string) =>
    apiFetch<{ comments: TicketComment[] }>(
      `/api/projects/${projectId}/tickets/${ticketId}/comments`
    ),

  create: (projectId: string, ticketId: string, content: string) =>
    apiFetch<{ message: string; comment: TicketComment }>(
      `/api/projects/${projectId}/tickets/${ticketId}/comments`,
      {
        method: "POST",
        body: JSON.stringify({ content }),
      }
    ),

  update: (
    projectId: string,
    ticketId: string,
    commentId: string,
    content: string
  ) =>
    apiFetch<{ message: string; comment: TicketComment }>(
      `/api/projects/${projectId}/tickets/${ticketId}/comments/${commentId}`,
      {
        method: "PATCH",
        body: JSON.stringify({ content }),
      }
    ),

  delete: (projectId: string, ticketId: string, commentId: string) =>
    apiFetch<{ message: string }>(
      `/api/projects/${projectId}/tickets/${ticketId}/comments/${commentId}`,
      { method: "DELETE" }
    ),
};
