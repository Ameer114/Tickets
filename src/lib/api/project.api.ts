import { apiFetch } from "@/lib/api-client";
import type { Project } from "./types";

export const projectApi = {
  list: () =>
    apiFetch<{ message: string; projects: Project[] }>("/api/projects"),

  get: (projectId: string) =>
    apiFetch<{ message: string; project: Project }>(
      `/api/projects/${projectId}`
    ),

  create: (data: {
    name: string;
    description?: string;
    projectKey: string;
    githubSyncEnabled?: boolean;
    visibility?: "private" | "public";
  }) =>
    apiFetch<{
      message: string;
      project: Project;
      github?: {
        enabled?: boolean;
        status: string;
        repository?: unknown;
        error?: string;
      } | null;
    }>("/api/projects", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  update: (
    projectId: string,
    data: { name?: string; description?: string | null }
  ) =>
    apiFetch<{ message: string; project: Project }>(
      `/api/projects/${projectId}`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  delete: (projectId: string) =>
    apiFetch<{ message: string; project: Project }>(
      `/api/projects/${projectId}`,
      { method: "DELETE" }
    ),
};
