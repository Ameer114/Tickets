import React from "react";
import type {
  FeatureStatus,
  GlobalRole,
  InvitationStatus,
  JoinRequestStatus,
  ProjectRole,
  ProjectStatus,
  TicketPriority,
  TicketStatus,
  TicketType,
} from "@/lib/api/types";

type BadgeProps = {
  children: React.ReactNode;
  className?: string;
};

export function Badge({ children, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      {children}
    </span>
  );
}

const TICKET_STATUS_STYLE: Record<TicketStatus, string> = {
  BACKLOG:
    "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  TODO:
    "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800/70",
  IN_PROGRESS:
    "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70",
  IN_REVIEW:
    "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/70",
  DONE:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70",
  CANCELLED:
    "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800/70",
};

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  BACKLOG: "Backlog",
  TODO: "To Do",
  IN_PROGRESS: "In Progress",
  IN_REVIEW: "In Review",
  DONE: "Done",
  CANCELLED: "Cancelled",
};

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return (
    <Badge className={TICKET_STATUS_STYLE[status]}>
      {TICKET_STATUS_LABEL[status]}
    </Badge>
  );
}

const PRIORITY_STYLE: Record<TicketPriority, string> = {
  LOW: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  MEDIUM:
    "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800/70",
  HIGH: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70",
  URGENT:
    "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800/70",
};

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return <Badge className={PRIORITY_STYLE[priority]}>{priority}</Badge>;
}

const TYPE_STYLE: Record<TicketType, string> = {
  TASK: "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/70",
  BUG: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800/70",
  STORY:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70",
};

export function TicketTypeBadge({ type }: { type: TicketType }) {
  return <Badge className={TYPE_STYLE[type]}>{type}</Badge>;
}

const FEATURE_STATUS_STYLE: Record<FeatureStatus, string> = {
  PLANNED:
    "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  IN_PROGRESS:
    "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70",
  COMPLETED:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70",
};

export function FeatureStatusBadge({ status }: { status: FeatureStatus }) {
  return (
    <Badge className={FEATURE_STATUS_STYLE[status]}>
      {status.replace("_", " ")}
    </Badge>
  );
}

const PROJECT_STATUS_STYLE: Record<ProjectStatus, string> = {
  ACTIVE:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70",
  ON_HOLD:
    "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70",
  COMPLETED:
    "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800/70",
  ARCHIVED:
    "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return (
    <Badge className={PROJECT_STATUS_STYLE[status]}>
      {status.replace("_", " ")}
    </Badge>
  );
}

const PROJECT_ROLE_STYLE: Record<ProjectRole, string> = {
  TEAM_LEAD:
    "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/70",
  TEACHER:
    "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800/70",
  DEVELOPER:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70",
};

export function ProjectRoleBadge({ role }: { role: ProjectRole }) {
  return (
    <Badge className={PROJECT_ROLE_STYLE[role]}>
      {role.replace("_", " ")}
    </Badge>
  );
}

const GLOBAL_ROLE_STYLE: Record<GlobalRole, string> = {
  PLATFORM_ADMIN:
    "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800/70",
  TEACHER:
    "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/70",
  USER: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
};

export function GlobalRoleBadge({ role }: { role: GlobalRole }) {
  return (
    <Badge className={GLOBAL_ROLE_STYLE[role]}>
      {role.replace("_", " ")}
    </Badge>
  );
}

export function RequestStatusBadge({
  status,
}: {
  status: InvitationStatus | JoinRequestStatus;
}) {
  const style =
    status === "ACCEPTED" || status === "APPROVED"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70"
      : status === "REJECTED"
        ? "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800/70"
        : status === "EXPIRED"
          ? "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700"
          : "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70";
  return <Badge className={style}>{status}</Badge>;
}
