export type GlobalRole = "USER" | "TEACHER" | "PLATFORM_ADMIN";

export type ProjectRole = "DEVELOPER" | "TEACHER" | "TEAM_LEAD";

export type AssignableProjectRole = "DEVELOPER" | "TEACHER";

export type ProjectStatus = "ACTIVE" | "ON_HOLD" | "COMPLETED" | "ARCHIVED";

export type InvitationStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "EXPIRED";

export type JoinRequestStatus = "PENDING" | "APPROVED" | "REJECTED";

export type FeatureStatus = "PLANNED" | "IN_PROGRESS" | "COMPLETED";

export type TicketType = "TASK" | "BUG" | "STORY";

export type TicketStatus =
  | "BACKLOG"
  | "TODO"
  | "IN_PROGRESS"
  | "IN_REVIEW"
  | "DONE"
  | "CANCELLED";

export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export type ProvisioningStatus =
  | "NOT_CONFIGURED"
  | "PENDING"
  | "ACTIVE"
  | "FAILED"
  | "REVOKED";

export type VcsConnectionStatus =
  | "CONNECTED"
  | "DISCONNECTED"
  | "EXPIRED"
  | "ERROR";

export type PullRequestState = "OPEN" | "CLOSED" | "MERGED";

export type ReviewState =
  | "PENDING"
  | "COMMENTED"
  | "APPROVED"
  | "CHANGES_REQUESTED"
  | "DISMISSED";

export type NotificationType =
  | "TICKET_ASSIGNED"
  | "TICKET_UPDATED"
  | "COMMENT_ADDED"
  | "PROJECT_INVITATION"
  | "JOIN_REQUEST_UPDATED"
  | "PR_CREATED"
  | "PR_REVIEWED"
  | "PR_MERGED"
  | "REPO_PROVISIONED"
  | "REPO_PROVISIONING_FAILED"
  | "BRANCH_PROVISIONED"
  | "BRANCH_PROVISIONING_FAILED"
  | "BRANCH_ACCESS_GRANTED"
  | "BRANCH_ACCESS_FAILED"
  | "BRANCH_ACCESS_REVOKED"
  | "TICKET_COMPLETED"
  | "SYSTEM";

export const GLOBAL_ROLES: readonly GlobalRole[] = [
  "USER",
  "TEACHER",
  "PLATFORM_ADMIN",
];

export const PROJECT_ROLES: readonly ProjectRole[] = [
  "DEVELOPER",
  "TEACHER",
  "TEAM_LEAD",
];

export const ASSIGNABLE_PROJECT_ROLES: readonly AssignableProjectRole[] = [
  "DEVELOPER",
  "TEACHER",
];

export const TICKET_STATUSES: readonly TicketStatus[] = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "DONE",
  "CANCELLED",
];

export const TICKET_TYPES: readonly TicketType[] = ["TASK", "BUG", "STORY"];

export const TICKET_PRIORITIES: readonly TicketPriority[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
];

export const FEATURE_STATUSES: readonly FeatureStatus[] = [
  "PLANNED",
  "IN_PROGRESS",
  "COMPLETED",
];

export type AuthUser = {
  id: string;
  name: string | null;
  email: string | null;
  globalRole: GlobalRole;
  createdAt?: string;
};

export type UserSummary = {
  id: string;
  name: string | null;
  email: string | null;
};

export type Project = {
  id: string;
  name: string;
  description: string | null;
  projectKey: string;
  status: ProjectStatus;
  createdById: string;
  ticketCounter: number;
  githubSyncEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ProjectMember = {
  id: string;
  userId: string;
  role: ProjectRole;
  joinedAt: string;
  activeTicketCount?: number;
  workloadLevel?: "Low" | "Medium" | "High";
  user: UserSummary;
};

export type Feature = {
  id: string;
  name: string;
  description: string | null;
  status: FeatureStatus;
  projectId: string;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: UserSummary;
  _count?: {
    tickets: number;
  };
};

export type Label = {
  id: string;
  name: string;
  color: string | null;
  projectId: string;
  createdAt: string;
  _count?: {
    tickets: number;
  };
};

export type Ticket = {
  id: string;
  key: string;
  ticketNumber: number;
  title: string;
  description: string | null;
  type: TicketType;
  status: TicketStatus;
  priority: TicketPriority;
  projectId: string;
  featureId: string | null;
  createdById: string;
  assigneeId: string | null;
  dueDate: string | null;
  githubBranchEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy?: UserSummary;
  assignee?: UserSummary | null;
  feature?: { id: string; name: string } | null;
};

export type TicketComment = {
  id: string;
  content: string;
  ticketId: string;
  authorId: string;
  createdAt: string;
  updatedAt: string;
  author: UserSummary;
};

export type TicketActivity = {
  id: string;
  action: string;
  details: Record<string, unknown> | null;
  projectId: string;
  ticketId: string | null;
  userId: string | null;
  createdAt: string;
  user: UserSummary | null;
};

export type ProjectInvitation = {
  id: string;
  projectId: string;
  invitedById: string;
  email: string;
  role: ProjectRole;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  updatedAt?: string;
  invitedBy?: {
    id: string;
    name: string | null;
    email?: string | null;
  };
  project?: {
    id: string;
    name: string;
    projectKey: string;
  };
};

export type ProjectJoinRequest = {
  id: string;
  projectId: string;
  userId: string;
  message: string | null;
  status: JoinRequestStatus;
  reviewedById: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt?: string;
  user: UserSummary;
  reviewedBy?: {
    id: string;
    name: string | null;
  } | null;
};

export type NotificationItem = {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string | null;
  link: string | null;
  isRead: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type AdminUserMembership = {
  role: ProjectRole;
  project: {
    id: string;
    name: string;
    projectKey: string;
  };
};

export type AdminUser = {
  id: string;
  name: string | null;
  email: string | null;
  globalRole: GlobalRole;
  emailVerified: string | null;
  createdAt: string;
  memberships: AdminUserMembership[];
};
