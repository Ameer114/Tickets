import { apiFetch } from "@/lib/api-client";
import type { Label } from "./types";

export const labelApi = {
  list: (projectId: string) =>
    apiFetch<{ labels: Label[] }>(`/api/projects/${projectId}/labels`),

  create: (projectId: string, data: { name: string; color?: string }) =>
    apiFetch<{ message: string; label: Label }>(
      `/api/projects/${projectId}/labels`,
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    ),

  update: (
    projectId: string,
    labelId: string,
    data: { name?: string; color?: string | null }
  ) =>
    apiFetch<{ message: string; label: Label }>(
      `/api/projects/${projectId}/labels/${labelId}`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  delete: (projectId: string, labelId: string) =>
    apiFetch<{ message: string }>(
      `/api/projects/${projectId}/labels/${labelId}`,
      { method: "DELETE" }
    ),

  listForTicket: (projectId: string, ticketId: string) =>
    apiFetch<{ labels: Label[] }>(
      `/api/projects/${projectId}/tickets/${ticketId}/labels`
    ),

  attachToTicket: (projectId: string, ticketId: string, labelId: string) =>
    apiFetch<{ message: string }>(
      `/api/projects/${projectId}/tickets/${ticketId}/labels`,
      {
        method: "POST",
        body: JSON.stringify({ labelId }),
      }
    ),

  removeFromTicket: (projectId: string, ticketId: string, labelId: string) =>
    apiFetch<{ message: string }>(
      `/api/projects/${projectId}/tickets/${ticketId}/labels`,
      {
        method: "DELETE",
        body: JSON.stringify({ labelId }),
      }
    ),
};
