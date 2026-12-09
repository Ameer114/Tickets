import { apiFetch } from "@/lib/api-client";
import type { AdminUser, GlobalRole } from "./types";

export const adminApi = {
  listUsers: () =>
    apiFetch<{ message: string; users: AdminUser[] }>("/api/admin/users"),

  updateGlobalRole: (userId: string, globalRole: GlobalRole) =>
    apiFetch<{
      message: string;
      user: {
        id: string;
        name: string | null;
        email: string | null;
        globalRole: GlobalRole;
      };
    }>(`/api/admin/users/${userId}/role`, {
      method: "PATCH",
      body: JSON.stringify({ globalRole }),
    }),
};
