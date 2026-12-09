import type { GlobalRole, ProjectRole } from "@/lib/api/types";

export function isPlatformAdmin(globalRole?: GlobalRole | null): boolean {
  return globalRole === "PLATFORM_ADMIN";
}

export function isGlobalTeacher(globalRole?: GlobalRole | null): boolean {
  return globalRole === "TEACHER";
}

export function isTeamLead(projectRole?: ProjectRole | null): boolean {
  return projectRole === "TEAM_LEAD";
}

export function isProjectTeacher(projectRole?: ProjectRole | null): boolean {
  return projectRole === "TEACHER";
}

export function isDeveloper(projectRole?: ProjectRole | null): boolean {
  return projectRole === "DEVELOPER";
}

export function canManageProjectMembers(
  projectRole?: ProjectRole | null
): boolean {
  return projectRole === "TEAM_LEAD";
}

export function canDeleteProject(projectRole?: ProjectRole | null): boolean {
  return projectRole === "TEAM_LEAD";
}

export function canManageInvitationsAndJoinRequests(
  projectRole?: ProjectRole | null
): boolean {
  return projectRole === "TEAM_LEAD";
}

export function canManageFeatures(projectRole?: ProjectRole | null): boolean {
  return projectRole === "TEAM_LEAD" || projectRole === "TEACHER";
}

export function canDeleteLabels(projectRole?: ProjectRole | null): boolean {
  return projectRole === "TEAM_LEAD" || projectRole === "TEACHER";
}

export function canCreateTickets(projectRole?: ProjectRole | null): boolean {
  return projectRole === "TEAM_LEAD";
}

export function canChangeTicketAssignee(
  projectRole?: ProjectRole | null
): boolean {
  return projectRole === "TEAM_LEAD";
}

export function canDeleteTickets(projectRole?: ProjectRole | null): boolean {
  return projectRole === "TEAM_LEAD" || projectRole === "TEACHER";
}

export function canEditTicket(
  projectRole: ProjectRole | null | undefined,
  userId: string,
  ticket: { createdById: string; assigneeId: string | null }
): boolean {
  if (!projectRole) return false;
  return (
    projectRole === "TEAM_LEAD" ||
    projectRole === "TEACHER" ||
    ticket.createdById === userId ||
    ticket.assigneeId === userId
  );
}

export function canManageComment(
  projectRole: ProjectRole | null | undefined,
  userId: string,
  authorId: string
): boolean {
  if (!projectRole) return false;
  return (
    authorId === userId ||
    projectRole === "TEAM_LEAD" ||
    projectRole === "TEACHER"
  );
}

export function canClaimAvailableTickets(
  projectRole?: ProjectRole | null
): boolean {
  return projectRole === "DEVELOPER";
}
