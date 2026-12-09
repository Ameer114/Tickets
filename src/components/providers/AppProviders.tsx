"use client";

import React from "react";
import { AuthProvider } from "./AuthProvider";
import { ThemeProvider } from "./ThemeProvider";
import { ToastProvider } from "./ToastProvider";
import { PwaRegistrar } from "@/components/pwa/PwaRegistrar";

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          {children}
          <PwaRegistrar />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
