import { apiFetch } from "@/lib/api-client";
import type {
  Ticket,
  TicketActivity,
  TicketPriority,
  TicketStatus,
  TicketType,
} from "./types";

export const ticketApi = {
  list: (projectId: string) =>
    apiFetch<{ tickets: Ticket[] }>(`/api/projects/${projectId}/tickets`),

  get: (projectId: string, ticketId: string) =>
    apiFetch<{ ticket: Ticket }>(
      `/api/projects/${projectId}/tickets/${ticketId}`
    ),

  create: (
    projectId: string,
    data: {
      title: string;
      description?: string;
      type?: TicketType;
      priority?: TicketPriority;
      featureId?: string | null;
      assigneeId?: string | null;
      dueDate?: string | null;
      githubBranchEnabled?: boolean;
    }
  ) =>
    apiFetch<{ message: string; ticket: Ticket }>(
      `/api/projects/${projectId}/tickets`,
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    ),

  update: (
    projectId: string,
    ticketId: string,
    data: {
      title?: string;
      description?: string | null;
      type?: TicketType;
      status?: TicketStatus;
      priority?: TicketPriority;
      featureId?: string | null;
      assigneeId?: string | null;
      dueDate?: string | null;
      githubBranchEnabled?: boolean;
    }
  ) =>
    apiFetch<{ message: string; ticket: Ticket }>(
      `/api/projects/${projectId}/tickets/${ticketId}`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  delete: (projectId: string, ticketId: string) =>
    apiFetch<{ message: string }>(
      `/api/projects/${projectId}/tickets/${ticketId}`,
      { method: "DELETE" }
    ),

  listAvailable: (projectId: string) =>
    apiFetch<{ message: string; tickets: Ticket[] }>(
      `/api/projects/${projectId}/tickets/available`
    ),

  claim: (projectId: string, ticketId: string) =>
    apiFetch<{
      message: string;
      ticket: Ticket;
      githubPermission?: {
        status: string;
        message?: string;
        error?: string;
      } | null;
    }>(
      `/api/projects/${projectId}/tickets/${ticketId}/claim`,
      { method: "POST" }
    ),

  release: (projectId: string, ticketId: string) =>
    apiFetch<{
      message: string;
      ticket: Ticket;
      githubPermission?: {
        status: string;
        message?: string;
        error?: string;
      } | null;
    }>(
      `/api/projects/${projectId}/tickets/${ticketId}/release`,
      { method: "POST" }
    ),

  autoAssign: (projectId: string, ticketId: string) =>
    apiFetch<{
      message: string;
      ticket: Ticket;
      selectedDeveloper: {
        userId: string;
        name: string | null;
        email: string | null;
        activeTicketCount: number;
      };
      workloads: Array<{
        userId: string;
        name: string | null;
        email: string | null;
        activeTicketCount: number;
      }>;
      githubPermission?: {
        status: string;
        message?: string;
        error?: string;
      } | null;
    }>(
      `/api/projects/${projectId}/tickets/${ticketId}/auto-assign`,
      { method: "POST" }
    ),

  listActivities: (projectId: string, ticketId: string) =>
    apiFetch<{ activities: TicketActivity[] }>(
      `/api/projects/${projectId}/tickets/${ticketId}/activities`
    ),
};
