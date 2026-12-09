import { apiFetch } from "@/lib/api-client";
import type { ProjectJoinRequest } from "./types";

export const joinRequestApi = {
  listForProject: (projectId: string) =>
    apiFetch<{ joinRequests: ProjectJoinRequest[] }>(
      `/api/projects/${projectId}/join-requests`
    ),

  create: (projectId: string, message?: string) =>
    apiFetch<{ joinRequest: ProjectJoinRequest }>(
      `/api/projects/${projectId}/join-requests`,
      {
        method: "POST",
        body: JSON.stringify({ message }),
      }
    ),

  review: (
    projectId: string,
    requestId: string,
    decision: "APPROVED" | "REJECTED"
  ) =>
    apiFetch<{ message: string }>(
      `/api/projects/${projectId}/join-requests/${requestId}`,
      {
        method: "PATCH",
        body: JSON.stringify({ decision }),
      }
    ),
};
