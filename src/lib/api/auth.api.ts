import { apiFetch } from "@/lib/api-client";
import type { AuthUser } from "./types";

export const authApi = {
  login: (data: { email: string; password: string }) =>
    apiFetch<{ message: string; user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  logout: () =>
    apiFetch<{ message: string }>("/api/auth/logout", {
      method: "POST",
    }),

  testDb: () =>
    apiFetch<{ success: boolean; message: string; userCount: number }>(
      "/api/test-db"
    ),
};
