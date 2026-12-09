import { apiFetch } from "@/lib/api-client";
import type { Feature, FeatureStatus } from "./types";

export const featureApi = {
  list: (projectId: string) =>
    apiFetch<{ message: string; features: Feature[] }>(
      `/api/projects/${projectId}/features`
    ),

  create: (
    projectId: string,
    data: { name: string; description?: string | null }
  ) =>
    apiFetch<{ message: string; feature: Feature }>(
      `/api/projects/${projectId}/features`,
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    ),

  update: (
    projectId: string,
    featureId: string,
    data: {
      name?: string;
      description?: string | null;
      status?: FeatureStatus;
    }
  ) =>
    apiFetch<{ message: string; feature: Feature }>(
      `/api/projects/${projectId}/features/${featureId}`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  delete: (projectId: string, featureId: string) =>
    apiFetch<{ message: string }>(
      `/api/projects/${projectId}/features/${featureId}`,
      { method: "DELETE" }
    ),
};
