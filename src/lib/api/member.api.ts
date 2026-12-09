import { apiFetch } from "@/lib/api-client";
import type { AssignableProjectRole, ProjectMember } from "./types";

export const memberApi = {
  list: (projectId: string) =>
    apiFetch<{ message: string; members: ProjectMember[] }>(
      `/api/projects/${projectId}/members`
    ),

  add: (
    projectId: string,
    data: { email: string; role: AssignableProjectRole }
  ) =>
    apiFetch<{ message: string; member: ProjectMember }>(
      `/api/projects/${projectId}/members`,
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    ),

  updateRole: (
    projectId: string,
    memberId: string,
    role: AssignableProjectRole
  ) =>
    apiFetch<{ message: string; member: ProjectMember }>(
      `/api/projects/${projectId}/members/${memberId}`,
      {
        method: "PATCH",
        body: JSON.stringify({ role }),
      }
    ),

  remove: (projectId: string, memberId: string) =>
    apiFetch<{ message: string }>(
      `/api/projects/${projectId}/members/${memberId}`,
      { method: "DELETE" }
    ),
};
