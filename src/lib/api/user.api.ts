import { apiFetch } from "@/lib/api-client";
import type { AuthUser } from "./types";

export const userApi = {
  register: (data: { name: string; email: string; password: string }) =>
    apiFetch<{ message: string; user: AuthUser }>("/api/users", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  me: () =>
    apiFetch<{ message: string; user: AuthUser }>("/api/users/me"),
};
