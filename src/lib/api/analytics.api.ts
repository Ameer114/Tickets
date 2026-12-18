import { apiFetch } from "@/lib/api-client";
import type { GlobalRole, ProjectRole, ProjectStatus } from "./types";

export type AdminProjectProgressItem = {
  id: string;
  name: string;
  projectKey: string;
  status: ProjectStatus;
  githubSyncEnabled: boolean;
  githubRepoFullName: string | null;
  githubRepoStatus: string | null;
  memberCount: number;
  featureCount: number;
  creatorName: string;
  totalTickets: number;
  doneTickets: number;
  inProgressTickets: number;
  todoTickets: number;
  overdueTickets: number;
  unassignedTickets: number;
  openPrs: number;
  mergedPrs: number;
  completionRate: number;
  createdAt: string;
};

export type AdminAnalyticsResponse = {
  summary: {
    totalUsers: number;
    verifiedUsers: number;
    totalTeachers: number;
    totalAdmins: number;
    totalProjects: number;
    activeProjects: number;
    githubSyncedProjects: number;
    activeRepos: number;
    totalTickets: number;
    completedTickets: number;
    completionRate: number;
    overdueTickets: number;
    unassignedTickets: number;
    openPullRequests: number;
    mergedPullRequests: number;
    recentWarningsCount: number;
  };
  roleBreakdown: Record<GlobalRole, number>;
  statusBreakdown: Record<string, number>;
  priorityBreakdown: Record<string, number>;
  projectProgress: AdminProjectProgressItem[];
  dailySeries: Array<{
    date: string;
    ticketsCreated: number;
    ticketsCompleted: number;
    usersRegistered: number;
  }>;
  recentRegistrations: Array<{
    id: string;
    name: string | null;
    email: string | null;
    globalRole: GlobalRole;
    createdAt: string;
  }>;
  recentAuditLogs: Array<{
    id: string;
    action: string;
    actorName: string;
    targetName: string;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
};

export type TeacherProjectSummary = {
  id: string;
  name: string;
  projectKey: string;
  status: ProjectStatus;
  myRole: ProjectRole;
  developerCount: number;
  atRiskStudents: number;
  totalTickets: number;
  doneTickets: number;
  inProgressTickets: number;
  todoTickets: number;
  overdueTickets: number;
  unassignedTickets: number;
  completionRate: number;
  featureCompleted: number;
  featureTotal: number;
  githubRepoFullName: string | null;
  openPrs: number;
  mergedPrs: number;
};

export type TeacherStudentReview = {
  projectId: string;
  projectName: string;
  projectKey: string;
  userId: string;
  name: string | null;
  email: string | null;
  githubLogin: string | null;
  activeCount: number;
  completedCount: number;
  inReviewCount: number;
  overdueCount: number;
  urgentOpenCount: number;
  warningsCount: number;
  riskLevel: "At Risk" | "Needs Attention" | "On Track";
  overdueTickets: Array<{
    id: string;
    key: string;
    title: string;
    dueDate: string;
  }>;
  openTickets: Array<{
    id: string;
    key: string;
    title: string;
    status: string;
  }>;
};

export type TeacherWarningItem = {
  id: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  targetUserId: string | null;
  targetUserName: string;
  severity: string;
  message: string;
  ticketKey: string | null;
  teacherName: string;
  createdAt: string;
};

export type TeacherAnalyticsResponse = {
  isGlobalTeacher: boolean;
  summary: {
    supervisedProjects: number;
    totalStudents: number;
    atRiskStudents: number;
    totalTickets: number;
    completedTickets: number;
    overdueTickets: number;
    inReviewTickets: number;
    completionRate: number;
    warningsSent: number;
  };
  statusBreakdown: Record<string, number>;
  dailySeries: Array<{
    date: string;
    ticketsCreated: number;
    ticketsCompleted: number;
  }>;
  projects: TeacherProjectSummary[];
  students: TeacherStudentReview[];
  recentWarnings: TeacherWarningItem[];
};

export const analyticsApi = {
  getAdminAnalytics: () =>
    apiFetch<AdminAnalyticsResponse>("/api/admin/analytics"),

  getTeacherAnalytics: () =>
    apiFetch<TeacherAnalyticsResponse>("/api/teacher/analytics"),

  sendTeacherWarning: (data: {
    projectId: string;
    targetUserId: string;
    ticketId?: string | null;
    severity?: "NOTICE" | "WARNING" | "URGENT";
    message: string;
  }) =>
    apiFetch<{ message: string; notificationId: string }>(
      "/api/teacher/warnings",
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    ),
};
