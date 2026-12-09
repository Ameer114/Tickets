import { prisma } from "@/lib/prisma";
import { createNotification } from "@/services/notification.service";
import type { NotificationType } from "@/generated/prisma/client";

const ACTIVE_TICKET_STATUSES = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
] as const;

export function buildLastNDaysBuckets(days: number, now = new Date()): string[] {
  const buckets: string[] = [];
  const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setUTCDate(base.getUTCDate() - i);
    buckets.push(d.toISOString().slice(0, 10));
  }
  return buckets;
}

export function classifyStudentRisk(params: {
  activeCount: number;
  completedCount: number;
  overdueCount: number;
}): "At Risk" | "Needs Attention" | "On Track" {
  if (params.overdueCount > 0 || (params.activeCount >= 5 && params.completedCount === 0)) {
    return "At Risk";
  }
  if (params.activeCount >= 4) {
    return "Needs Attention";
  }
  return "On Track";
}

// ------------------------------------------------
// PLATFORM ADMIN ANALYTICS
// ------------------------------------------------

export async function getPlatformAdminAnalytics(adminUserId: string) {
  const admin = await prisma.user.findUnique({
    where: { id: adminUserId },
    select: { globalRole: true },
  });

  if (!admin || admin.globalRole !== "PLATFORM_ADMIN") {
    return {
      error: "Only Platform Admins can access platform-wide analytics.",
      status: 403 as const,
    };
  }

  const now = new Date();
  const days = buildLastNDaysBuckets(14, now);
  const windowStart = new Date(`${days[0]}T00:00:00.000Z`);

  const [
    users,
    projects,
    tickets,
    vcsRepos,
    pullRequests,
    auditLogs,
    recentWarningsCount,
  ] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        globalRole: true,
        emailVerified: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.project.findMany({
      include: {
        creator: { select: { id: true, name: true, email: true } },
        _count: { select: { members: true, features: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.ticket.findMany({
      select: {
        id: true,
        projectId: true,
        status: true,
        priority: true,
        type: true,
        assigneeId: true,
        dueDate: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.vcsRepository.findMany({
      select: {
        projectId: true,
        provisioningStatus: true,
        fullName: true,
        htmlUrl: true,
      },
    }),
    prisma.vcsPullRequest.findMany({
      select: {
        state: true,
        reviewState: true,
        repository: { select: { projectId: true } },
      },
    }),
    prisma.adminAuditLog.findMany({
      include: {
        actor: { select: { id: true, name: true, email: true } },
        targetUser: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
    prisma.activityLog.count({
      where: {
        action: "TEACHER_WARNING_SENT",
        createdAt: { gte: windowStart },
      },
    }),
  ]);

  const statusBreakdown: Record<string, number> = {
    BACKLOG: 0,
    TODO: 0,
    IN_PROGRESS: 0,
    IN_REVIEW: 0,
    DONE: 0,
    CANCELLED: 0,
  };
  const priorityBreakdown: Record<string, number> = {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 0,
    URGENT: 0,
  };
  const projectTicketStats = new Map<
    string,
    {
      total: number;
      done: number;
      inProgress: number;
      inReview: number;
      todo: number;
      backlog: number;
      cancelled: number;
      overdue: number;
      unassigned: number;
    }
  >();

  let overdueTickets = 0;
  let unassignedTickets = 0;

  for (const t of tickets) {
    statusBreakdown[t.status] = (statusBreakdown[t.status] ?? 0) + 1;
    priorityBreakdown[t.priority] = (priorityBreakdown[t.priority] ?? 0) + 1;

    const bucket = projectTicketStats.get(t.projectId) ?? {
      total: 0,
      done: 0,
      inProgress: 0,
      inReview: 0,
      todo: 0,
      backlog: 0,
      cancelled: 0,
      overdue: 0,
      unassigned: 0,
    };

    bucket.total += 1;
    if (t.status === "DONE") bucket.done += 1;
    else if (t.status === "IN_PROGRESS") bucket.inProgress += 1;
    else if (t.status === "IN_REVIEW") bucket.inReview += 1;
    else if (t.status === "TODO") bucket.todo += 1;
    else if (t.status === "BACKLOG") bucket.backlog += 1;
    else if (t.status === "CANCELLED") bucket.cancelled += 1;

    const isOpen =
      t.status !== "DONE" && t.status !== "CANCELLED";
    if (isOpen && !t.assigneeId) {
      unassignedTickets += 1;
      bucket.unassigned += 1;
    }
    if (isOpen && t.dueDate && t.dueDate < now) {
      overdueTickets += 1;
      bucket.overdue += 1;
    }

    projectTicketStats.set(t.projectId, bucket);
  }

  const repoByProject = new Map(vcsRepos.map((r) => [r.projectId, r]));
  const prByProject = new Map<string, { open: number; merged: number }>();
  let openPullRequests = 0;
  let mergedPullRequests = 0;
  for (const pr of pullRequests) {
    if (pr.state === "OPEN") openPullRequests += 1;
    if (pr.state === "MERGED") mergedPullRequests += 1;
    const stats = prByProject.get(pr.repository.projectId) ?? {
      open: 0,
      merged: 0,
    };
    if (pr.state === "OPEN") stats.open += 1;
    if (pr.state === "MERGED") stats.merged += 1;
    prByProject.set(pr.repository.projectId, stats);
  }

  const projectProgress = projects.map((p) => {
    const s = projectTicketStats.get(p.id) ?? {
      total: 0,
      done: 0,
      inProgress: 0,
      inReview: 0,
      todo: 0,
      backlog: 0,
      cancelled: 0,
      overdue: 0,
      unassigned: 0,
    };
    const effectiveTotal = Math.max(0, s.total - s.cancelled);
    const completionRate =
      effectiveTotal > 0 ? Math.round((s.done / effectiveTotal) * 100) : 0;
    const repo = repoByProject.get(p.id);
    const prs = prByProject.get(p.id) ?? { open: 0, merged: 0 };

    return {
      id: p.id,
      name: p.name,
      projectKey: p.projectKey,
      status: p.status,
      githubSyncEnabled: p.githubSyncEnabled,
      githubRepoFullName: repo?.fullName ?? null,
      githubRepoStatus: repo?.provisioningStatus ?? null,
      memberCount: p._count.members,
      featureCount: p._count.features,
      creatorName: p.creator.name || p.creator.email || "Unknown",
      totalTickets: s.total,
      doneTickets: s.done,
      inProgressTickets: s.inProgress + s.inReview,
      todoTickets: s.todo + s.backlog,
      overdueTickets: s.overdue,
      unassignedTickets: s.unassigned,
      openPrs: prs.open,
      mergedPrs: prs.merged,
      completionRate,
      createdAt: p.createdAt.toISOString(),
    };
  });

  // 14-day daily time series from real ticket & registration timestamps
  const dailyMap = new Map(
    days.map((date) => [
      date,
      { date, ticketsCreated: 0, ticketsCompleted: 0, usersRegistered: 0 },
    ])
  );

  for (const t of tickets) {
    if (t.createdAt >= windowStart) {
      const key = t.createdAt.toISOString().slice(0, 10);
      const row = dailyMap.get(key);
      if (row) row.ticketsCreated += 1;
    }
    if (t.status === "DONE" && t.updatedAt >= windowStart) {
      const key = t.updatedAt.toISOString().slice(0, 10);
      const row = dailyMap.get(key);
      if (row) row.ticketsCompleted += 1;
    }
  }

  for (const u of users) {
    if (u.createdAt >= windowStart) {
      const key = u.createdAt.toISOString().slice(0, 10);
      const row = dailyMap.get(key);
      if (row) row.usersRegistered += 1;
    }
  }

  const totalTickets = tickets.length;
  const completedTickets = statusBreakdown.DONE;
  const effectivePlatformTotal = Math.max(
    0,
    totalTickets - statusBreakdown.CANCELLED
  );

  const roleBreakdown = {
    USER: users.filter((u) => u.globalRole === "USER").length,
    TEACHER: users.filter((u) => u.globalRole === "TEACHER").length,
    PLATFORM_ADMIN: users.filter((u) => u.globalRole === "PLATFORM_ADMIN").length,
  };

  return {
    summary: {
      totalUsers: users.length,
      verifiedUsers: users.filter((u) => Boolean(u.emailVerified)).length,
      totalTeachers: roleBreakdown.TEACHER,
      totalAdmins: roleBreakdown.PLATFORM_ADMIN,
      totalProjects: projects.length,
      activeProjects: projects.filter((p) => p.status === "ACTIVE").length,
      githubSyncedProjects: projects.filter((p) => p.githubSyncEnabled).length,
      activeRepos: vcsRepos.filter((r) => r.provisioningStatus === "ACTIVE")
        .length,
      totalTickets,
      completedTickets,
      completionRate:
        effectivePlatformTotal > 0
          ? Math.round((completedTickets / effectivePlatformTotal) * 100)
          : 0,
      overdueTickets,
      unassignedTickets,
      openPullRequests,
      mergedPullRequests,
      recentWarningsCount,
    },
    roleBreakdown,
    statusBreakdown,
    priorityBreakdown,
    projectProgress,
    dailySeries: Array.from(dailyMap.values()),
    recentRegistrations: users.slice(0, 6).map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      globalRole: u.globalRole,
      createdAt: u.createdAt.toISOString(),
    })),
    recentAuditLogs: auditLogs.map((a) => ({
      id: a.id,
      action: a.action,
      actorName: a.actor.name || a.actor.email || "Admin",
      targetName: a.targetUser.name || a.targetUser.email || "User",
      metadata: a.metadata,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

// ------------------------------------------------
// TEACHER SUPERVISION ANALYTICS & WARNINGS
// ------------------------------------------------

export async function getTeacherAnalytics(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, globalRole: true, name: true, email: true },
  });

  if (!user) {
    return { error: "Authentication required.", status: 401 as const };
  }

  // Respect strict RBAC: Teachers only review projects they belong to as TEACHER or TEAM_LEAD
  const memberships = await prisma.projectMember.findMany({
    where: {
      userId,
      role: { in: ["TEACHER", "TEAM_LEAD"] },
    },
    select: { projectId: true, role: true },
  });

  const projectIds = memberships.map((m) => m.projectId);
  const myRoleByProject = new Map(memberships.map((m) => [m.projectId, m.role]));

  const now = new Date();
  const days = buildLastNDaysBuckets(14, now);
  const windowStart = new Date(`${days[0]}T00:00:00.000Z`);

  if (projectIds.length === 0) {
    return {
      isGlobalTeacher: user.globalRole === "TEACHER",
      summary: {
        supervisedProjects: 0,
        totalStudents: 0,
        atRiskStudents: 0,
        totalTickets: 0,
        completedTickets: 0,
        overdueTickets: 0,
        inReviewTickets: 0,
        completionRate: 0,
        warningsSent: 0,
      },
      statusBreakdown: {
        BACKLOG: 0,
        TODO: 0,
        IN_PROGRESS: 0,
        IN_REVIEW: 0,
        DONE: 0,
        CANCELLED: 0,
      },
      dailySeries: days.map((date) => ({
        date,
        ticketsCreated: 0,
        ticketsCompleted: 0,
      })),
      projects: [],
      students: [],
      recentWarnings: [],
    };
  }

  const [projects, warningLogs] = await Promise.all([
    prisma.project.findMany({
      where: { id: { in: projectIds } },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                vcsConnections: {
                  where: { provider: "GITHUB", status: "CONNECTED" },
                  select: { accountLogin: true },
                  take: 1,
                },
              },
            },
          },
        },
        features: {
          select: { id: true, status: true },
        },
        tickets: {
          select: {
            id: true,
            key: true,
            title: true,
            status: true,
            priority: true,
            assigneeId: true,
            dueDate: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        vcsRepositories: {
          select: {
            fullName: true,
            htmlUrl: true,
            provisioningStatus: true,
            pullRequests: { select: { state: true } },
          },
          take: 1,
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.activityLog.findMany({
      where: {
        projectId: { in: projectIds },
        action: "TEACHER_WARNING_SENT",
      },
      include: {
        project: { select: { id: true, name: true, projectKey: true } },
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  const statusBreakdown: Record<string, number> = {
    BACKLOG: 0,
    TODO: 0,
    IN_PROGRESS: 0,
    IN_REVIEW: 0,
    DONE: 0,
    CANCELLED: 0,
  };

  const dailyMap = new Map(
    days.map((date) => [date, { date, ticketsCreated: 0, ticketsCompleted: 0 }])
  );

  // Count warnings sent per (projectId, studentId)
  const warningCountMap = new Map<string, number>();
  for (const log of warningLogs) {
    const details = log.details as { targetUserId?: string } | null;
    if (details?.targetUserId) {
      const key = `${log.projectId}:${details.targetUserId}`;
      warningCountMap.set(key, (warningCountMap.get(key) ?? 0) + 1);
    }
  }

  let totalTickets = 0;
  let completedTickets = 0;
  let cancelledTickets = 0;
  let overdueTickets = 0;
  let inReviewTickets = 0;
  const uniqueStudentIds = new Set<string>();
  const atRiskStudentIds = new Set<string>();

  type StudentRow = {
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
    overdueTickets: Array<{ id: string; key: string; title: string; dueDate: string }>;
    openTickets: Array<{ id: string; key: string; title: string; status: string }>;
  };

  const students: StudentRow[] = [];

  const projectSummaries = projects.map((proj) => {
    let pDone = 0;
    let pCancelled = 0;
    let pOverdue = 0;
    let pInProgress = 0;
    let pInReview = 0;
    let pUnassigned = 0;

    const devStats = new Map<
      string,
      {
        active: number;
        done: number;
        inReview: number;
        overdue: number;
        urgentOpen: number;
        overdueTickets: Array<{ id: string; key: string; title: string; dueDate: string }>;
        openTickets: Array<{ id: string; key: string; title: string; status: string }>;
      }
    >();

    for (const m of proj.members) {
      if (m.role === "DEVELOPER") {
        uniqueStudentIds.add(m.userId);
        devStats.set(m.userId, {
          active: 0,
          done: 0,
          inReview: 0,
          overdue: 0,
          urgentOpen: 0,
          overdueTickets: [],
          openTickets: [],
        });
      }
    }

    for (const t of proj.tickets) {
      totalTickets += 1;
      statusBreakdown[t.status] = (statusBreakdown[t.status] ?? 0) + 1;

      if (t.status === "DONE") {
        pDone += 1;
        completedTickets += 1;
      } else if (t.status === "CANCELLED") {
        pCancelled += 1;
        cancelledTickets += 1;
      } else {
        if (t.status === "IN_PROGRESS") pInProgress += 1;
        if (t.status === "IN_REVIEW") {
          pInReview += 1;
          inReviewTickets += 1;
        }
        if (!t.assigneeId) pUnassigned += 1;
        if (t.dueDate && t.dueDate < now) {
          pOverdue += 1;
          overdueTickets += 1;
        }
      }

      if (t.createdAt >= windowStart) {
        const dRow = dailyMap.get(t.createdAt.toISOString().slice(0, 10));
        if (dRow) dRow.ticketsCreated += 1;
      }
      if (t.status === "DONE" && t.updatedAt >= windowStart) {
        const dRow = dailyMap.get(t.updatedAt.toISOString().slice(0, 10));
        if (dRow) dRow.ticketsCompleted += 1;
      }

      if (t.assigneeId && devStats.has(t.assigneeId)) {
        const ds = devStats.get(t.assigneeId)!;
        if (t.status === "DONE") {
          ds.done += 1;
        } else if (
          (ACTIVE_TICKET_STATUSES as readonly string[]).includes(t.status)
        ) {
          ds.active += 1;
          ds.openTickets.push({
            id: t.id,
            key: t.key,
            title: t.title,
            status: t.status,
          });
          if (t.status === "IN_REVIEW") ds.inReview += 1;
          if (t.priority === "URGENT" || t.priority === "HIGH") {
            ds.urgentOpen += 1;
          }
          if (t.dueDate && t.dueDate < now) {
            ds.overdue += 1;
            ds.overdueTickets.push({
              id: t.id,
              key: t.key,
              title: t.title,
              dueDate: t.dueDate.toISOString(),
            });
          }
        }
      }
    }

    let projectAtRiskStudents = 0;
    for (const m of proj.members) {
      if (m.role !== "DEVELOPER") continue;
      const ds = devStats.get(m.userId)!;
      const riskLevel = classifyStudentRisk({
        activeCount: ds.active,
        completedCount: ds.done,
        overdueCount: ds.overdue,
      });
      if (riskLevel === "At Risk") {
        projectAtRiskStudents += 1;
        atRiskStudentIds.add(m.userId);
      }

      students.push({
        projectId: proj.id,
        projectName: proj.name,
        projectKey: proj.projectKey,
        userId: m.userId,
        name: m.user.name,
        email: m.user.email,
        githubLogin: m.user.vcsConnections[0]?.accountLogin ?? null,
        activeCount: ds.active,
        completedCount: ds.done,
        inReviewCount: ds.inReview,
        overdueCount: ds.overdue,
        urgentOpenCount: ds.urgentOpen,
        warningsCount: warningCountMap.get(`${proj.id}:${m.userId}`) ?? 0,
        riskLevel,
        overdueTickets: ds.overdueTickets,
        openTickets: ds.openTickets.slice(0, 5),
      });
    }

    const total = proj.tickets.length;
    const effective = Math.max(0, total - pCancelled);
    const completionRate =
      effective > 0 ? Math.round((pDone / effective) * 100) : 0;

    const repo = proj.vcsRepositories[0] ?? null;

    return {
      id: proj.id,
      name: proj.name,
      projectKey: proj.projectKey,
      status: proj.status,
      myRole: myRoleByProject.get(proj.id) ?? "TEACHER",
      developerCount: devStats.size,
      atRiskStudents: projectAtRiskStudents,
      totalTickets: total,
      doneTickets: pDone,
      inProgressTickets: pInProgress + pInReview,
      todoTickets: Math.max(
        0,
        total - pDone - pCancelled - pInProgress - pInReview
      ),
      overdueTickets: pOverdue,
      unassignedTickets: pUnassigned,
      completionRate,
      featureCompleted: proj.features.filter((f) => f.status === "COMPLETED")
        .length,
      featureTotal: proj.features.length,
      githubRepoFullName: repo?.fullName ?? null,
      openPrs:
        repo?.pullRequests.filter((pr) => pr.state === "OPEN").length ?? 0,
      mergedPrs:
        repo?.pullRequests.filter((pr) => pr.state === "MERGED").length ?? 0,
    };
  });

  // Sort at-risk students to the top for quick supervisor action
  const riskOrder = { "At Risk": 0, "Needs Attention": 1, "On Track": 2 };
  students.sort((a, b) => {
    if (riskOrder[a.riskLevel] !== riskOrder[b.riskLevel]) {
      return riskOrder[a.riskLevel] - riskOrder[b.riskLevel];
    }
    if (a.overdueCount !== b.overdueCount) {
      return b.overdueCount - a.overdueCount;
    }
    return b.activeCount - a.activeCount;
  });

  const effectiveTotal = Math.max(0, totalTickets - cancelledTickets);

  return {
    isGlobalTeacher: user.globalRole === "TEACHER",
    summary: {
      supervisedProjects: projects.length,
      totalStudents: uniqueStudentIds.size,
      atRiskStudents: atRiskStudentIds.size,
      totalTickets,
      completedTickets,
      overdueTickets,
      inReviewTickets,
      completionRate:
        effectiveTotal > 0
          ? Math.round((completedTickets / effectiveTotal) * 100)
          : 0,
      warningsSent: warningLogs.length,
    },
    statusBreakdown,
    dailySeries: Array.from(dailyMap.values()),
    projects: projectSummaries,
    students,
    recentWarnings: warningLogs.slice(0, 15).map((w) => {
      const details = (w.details ?? {}) as {
        targetUserId?: string;
        targetUserName?: string;
        severity?: string;
        message?: string;
        ticketKey?: string | null;
      };
      return {
        id: w.id,
        projectId: w.projectId,
        projectKey: w.project.projectKey,
        projectName: w.project.name,
        targetUserId: details.targetUserId ?? null,
        targetUserName: details.targetUserName ?? "Student",
        severity: details.severity ?? "WARNING",
        message: details.message ?? "",
        ticketKey: details.ticketKey ?? null,
        teacherName: w.user?.name || w.user?.email || "Teacher",
        createdAt: w.createdAt.toISOString(),
      };
    }),
  };
}

export async function sendTeacherStudentWarning(params: {
  teacherUserId: string;
  projectId: string;
  targetUserId: string;
  ticketId?: string | null;
  severity?: "NOTICE" | "WARNING" | "URGENT";
  message: string;
}) {
  const cleanMessage = params.message.trim();
  if (!cleanMessage) {
    return { error: "Warning message cannot be empty.", status: 400 as const };
  }

  const [teacherMembership, targetMembership, project, teacher] =
    await Promise.all([
      prisma.projectMember.findUnique({
        where: {
          userId_projectId: {
            userId: params.teacherUserId,
            projectId: params.projectId,
          },
        },
      }),
      prisma.projectMember.findUnique({
        where: {
          userId_projectId: {
            userId: params.targetUserId,
            projectId: params.projectId,
          },
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.project.findUnique({
        where: { id: params.projectId },
        select: { id: true, name: true, projectKey: true },
      }),
      prisma.user.findUnique({
        where: { id: params.teacherUserId },
        select: { id: true, name: true, email: true },
      }),
    ]);

  if (
    !teacherMembership ||
    !["TEACHER", "TEAM_LEAD"].includes(teacherMembership.role)
  ) {
    return {
      error: "Only project Teachers or Team Leads can issue student warnings.",
      status: 403 as const,
    };
  }

  if (!targetMembership || !project) {
    return {
      error: "Student membership not found in this project.",
      status: 404 as const,
    };
  }

  let ticketInfo: { id: string; key: string; title: string } | null = null;
  if (params.ticketId) {
    ticketInfo = await prisma.ticket.findFirst({
      where: { id: params.ticketId, projectId: params.projectId },
      select: { id: true, key: true, title: true },
    });
    if (!ticketInfo) {
      return {
        error: "Referenced ticket not found in this project.",
        status: 404 as const,
      };
    }
  }

  const severity =
    params.severity === "NOTICE" || params.severity === "URGENT"
      ? params.severity
      : "WARNING";
  const teacherName = teacher?.name || teacher?.email || "Supervisor";
  const targetName =
    targetMembership.user.name || targetMembership.user.email || "Student";

  await prisma.activityLog.create({
    data: {
      action: "TEACHER_WARNING_SENT",
      projectId: project.id,
      ticketId: ticketInfo?.id ?? null,
      userId: params.teacherUserId,
      details: {
        targetUserId: targetMembership.userId,
        targetUserName: targetName,
        severity,
        ticketKey: ticketInfo?.key ?? null,
        message: cleanMessage,
      },
    },
  });

  const link = ticketInfo
    ? `/projects/${project.id}/tickets/${ticketInfo.id}`
    : `/projects/${project.id}`;

  const notification = await createNotification({
    userId: targetMembership.userId,
    type: "SYSTEM" as NotificationType,
    title:
      severity === "URGENT"
        ? `Urgent Supervisor Warning · ${project.projectKey}`
        : `Supervisor ${severity === "NOTICE" ? "Notice" : "Warning"} · ${project.projectKey}`,
    message: ticketInfo
      ? `[${ticketInfo.key}] ${teacherName}: ${cleanMessage}`
      : `${teacherName} (${project.name}): ${cleanMessage}`,
    link,
    metadata: {
      warning: true,
      severity,
      projectId: project.id,
      ticketId: ticketInfo?.id ?? null,
      teacherUserId: params.teacherUserId,
    },
  });

  return {
    message: `Warning sent to ${targetName}.`,
    notificationId: notification.id,
  };
}
