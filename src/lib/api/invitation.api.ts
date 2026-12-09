import { apiFetch } from "@/lib/api-client";
import type { AssignableProjectRole, ProjectInvitation } from "./types";

export const invitationApi = {
  listMine: () =>
    apiFetch<{ invitations: ProjectInvitation[] }>("/api/invitations"),

  respond: (invitationId: string, decision: "ACCEPTED" | "REJECTED") =>
    apiFetch<{ message: string }>(`/api/invitations/${invitationId}`, {
      method: "PATCH",
      body: JSON.stringify({ decision }),
    }),

  listForProject: (projectId: string) =>
    apiFetch<{ invitations: ProjectInvitation[] }>(
      `/api/projects/${projectId}/invitations`
    ),

  createForProject: (
    projectId: string,
    data: { email: string; role: AssignableProjectRole }
  ) =>
    apiFetch<{ invitation: ProjectInvitation }>(
      `/api/projects/${projectId}/invitations`,
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    ),
};
