"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  GraduationCap,
  Inbox,
  Kanban,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Mail,
  Menu,
  Moon,
  Search,
  Settings,
  Shield,
  Sparkles,
  Sun,
  UserPlus,
  Users,
  FileClock,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useTheme } from "@/components/providers/ThemeProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { GlobalRoleBadge } from "@/components/ui/Badge";
import {
  analyticsApi,
  notificationApi,
  projectApi,
  ticketApi,
  type NotificationItem,
  type Project,
  type Ticket,
} from "@/lib/api";
import { isPlatformAdmin } from "@/lib/permissions";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};

const PRIMARY_NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/projects", label: "My Projects", icon: FolderKanban },
  { href: "/tasks", label: "My Tasks", icon: ListTodo },
  { href: "/available-tasks", label: "Available Tasks", icon: Sparkles },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/invitations", label: "Invitations", icon: Mail },
  { href: "/join-requests", label: "Join Requests", icon: UserPlus },
  { href: "/settings", label: "Settings", icon: Settings },
];

const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Admin Overview", icon: Shield },
  { href: "/admin/users", label: "User Management", icon: Users },
  { href: "/admin/teachers", label: "Teachers", icon: GraduationCap },
  { href: "/admin/projects", label: "Project Admin", icon: FolderKanban },
  { href: "/admin/audit-logs", label: "Audit Logs", icon: FileClock },
];

function formatSegment(seg: string): string {
  const map: Record<string, string> = {
    projects: "My Projects",
    tasks: "My Tasks",
    "available-tasks": "Available Tasks",
    notifications: "Notifications",
    invitations: "Invitations",
    "join-requests": "Join Requests",
    teacher: "Teacher Review",
    settings: "Settings",
    admin: "Administration",
    users: "User Management",
    teachers: "Teachers",
    "audit-logs": "Audit Logs",
  };
  return map[seg] ?? seg;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [unreadCount, setUnreadCount] = useState(0);
  const [showTeacherNav, setShowTeacherNav] = useState(false);
  const [teacherAtRiskCount, setTeacherAtRiskCount] = useState(0);
  const [recentNotifications, setRecentNotifications] = useState<
    NotificationItem[]
  >([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);

  // Global search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchProjects, setSearchProjects] = useState<Project[]>([]);
  const [searchTickets, setSearchTickets] = useState<Ticket[]>([]);
  const searchLoadedRef = useRef(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const loadUnread = useCallback(async () => {
    try {
      const res = await notificationApi.unreadCount();
      setUnreadCount(res.unreadCount);
    } catch {
      // Ignore background count errors
    }
  }, []);

  const loadRecentNotifications = useCallback(async () => {
    setLoadingNotifs(true);
    try {
      const res = await notificationApi.list(false, 8);
      setRecentNotifications(res.notifications);
    } catch {
      setRecentNotifications([]);
    } finally {
      setLoadingNotifs(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const triggerRefresh = () => {
      if (active) void loadUnread();
    };
    Promise.resolve().then(() => {
      if (!active) return;
      void loadUnread();
      analyticsApi
        .getTeacherAnalytics()
        .then((res) => {
          if (!active) return;
          setShowTeacherNav(res.isGlobalTeacher || res.projects.length > 0);
          setTeacherAtRiskCount(res.summary.atRiskStudents);
        })
        .catch(() => {});
    });
    window.addEventListener("notifications:refresh", triggerRefresh);
    const timer = window.setInterval(loadUnread, 10000);
    return () => {
      active = false;
      window.removeEventListener("notifications:refresh", triggerRefresh);
      window.clearInterval(timer);
    };
  }, [user, loadUnread]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const ensureSearchIndex = useCallback(async () => {
    if (searchLoadedRef.current) return;
    setSearchLoading(true);
    try {
      const projRes = await projectApi.list();
      setSearchProjects(projRes.projects);
      const ticketResults = await Promise.all(
        projRes.projects.slice(0, 8).map((p) =>
          ticketApi
            .list(p.id)
            .then((r) => r.tickets)
            .catch(() => [] as Ticket[])
        )
      );
      setSearchTickets(ticketResults.flat());
      searchLoadedRef.current = true;
    } catch {
      // Leave search empty on error
    } finally {
      setSearchLoading(false);
    }
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { projects: [] as Project[], tickets: [] as Ticket[] };
    return {
      projects: searchProjects
        .filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.projectKey.toLowerCase().includes(q)
        )
        .slice(0, 5),
      tickets: searchTickets
        .filter(
          (t) =>
            t.key.toLowerCase().includes(q) ||
            t.title.toLowerCase().includes(q)
        )
        .slice(0, 6),
    };
  }, [searchQuery, searchProjects, searchTickets]);

  const breadcrumbs = useMemo(() => {
    const parts = pathname.split("/").filter(Boolean);
    if (parts.length === 0) {
      return [{ label: "Overview", href: "/" }];
    }
    return parts.map((part, idx) => ({
      label: formatSegment(part),
      href: `/${parts.slice(0, idx + 1).join("/")}`,
    }));
  }, [pathname]);

  const handleMarkRead = async (n: NotificationItem) => {
    if (!n.isRead) {
      await notificationApi.markRead(n.id);
      await Promise.all([loadUnread(), loadRecentNotifications()]);
    }
    const meta = n.metadata as
      | { projectId?: string; ticketId?: string }
      | null
      | undefined;
    const target =
      n.link && n.link.startsWith("/")
        ? n.link
        : meta?.projectId && meta?.ticketId
          ? `/projects/${meta.projectId}?tab=board&ticket=${meta.ticketId}`
          : null;
    if (target) {
      setNotifOpen(false);
      router.push(target);
    }
  };

  const handleMarkAllRead = async () => {
    await notificationApi.markAllRead();
    await Promise.all([loadUnread(), loadRecentNotifications()]);
    toast({ title: "All notifications marked as read", variant: "success" });
  };

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  if (!user) return null;

  const adminAllowed = isPlatformAdmin(user.globalRole);

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col">
      {/* Brand Header */}
      <div className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-3.5">
        <Link
          href="/"
          onClick={() => isMobile && setMobileNavOpen(false)}
          className="flex items-center gap-2.5 overflow-hidden"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Kanban className="h-4 w-4" />
          </div>
          {(!collapsed || isMobile) && (
            <span className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              TrackFlow
            </span>
          )}
        </Link>

        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="hidden rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] lg:inline-flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <div className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
        <nav className="space-y-1" aria-label="Primary Navigation">
          {(!collapsed || isMobile) && (
            <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              Workspace
            </p>
          )}
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => isMobile && setMobileNavOpen(false)}
                title={collapsed && !isMobile ? item.label : undefined}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {(!collapsed || isMobile) && (
                  <span className="flex-1 truncate">{item.label}</span>
                )}
                {item.href === "/notifications" &&
                  unreadCount > 0 &&
                  (!collapsed || isMobile) && (
                    <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {unreadCount}
                    </span>
                  )}
              </Link>
            );
          })}
        </nav>

        {showTeacherNav && (
          <nav className="space-y-1" aria-label="Supervision">
            {(!collapsed || isMobile) && (
              <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                Supervision
              </p>
            )}
            <Link
              href="/teacher"
              onClick={() => isMobile && setMobileNavOpen(false)}
              title={collapsed && !isMobile ? "Teacher Review" : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition ${
                pathname.startsWith("/teacher")
                  ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              }`}
            >
              <GraduationCap className="h-4 w-4 shrink-0" />
              {(!collapsed || isMobile) && (
                <span className="flex-1 truncate">Teacher Review</span>
              )}
              {teacherAtRiskCount > 0 && (!collapsed || isMobile) && (
                <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                  {teacherAtRiskCount}
                </span>
              )}
            </Link>
          </nav>
        )}

        {adminAllowed && (
          <nav className="space-y-1" aria-label="Administration">
            {(!collapsed || isMobile) && (
              <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                Administration
              </p>
            )}
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/admin"
                  ? pathname === "/admin"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => isMobile && setMobileNavOpen(false)}
                  title={collapsed && !isMobile ? item.label : undefined}
                  className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition ${
                    active
                      ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {(!collapsed || isMobile) && (
                    <span className="truncate">{item.label}</span>
                  )}
                </Link>
              );
            })}
          </nav>
        )}
      </div>

      {/* User Footer */}
      <div className="border-t border-[var(--border-subtle)] p-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
            {(user.name || user.email || "U").charAt(0).toUpperCase()}
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                {user.name || "Unnamed User"}
              </p>
              <div className="mt-0.5">
                <GlobalRoleBadge role={user.globalRole} />
              </div>
            </div>
          )}
          {(!collapsed || isMobile) && (
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-red-600"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-all duration-200 lg:block ${
          collapsed ? "w-[68px]" : "w-64"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="h-full w-72 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Breadcrumbs */}
            <nav
              aria-label="Breadcrumb"
              className="hidden items-center gap-1.5 text-xs text-[var(--text-secondary)] sm:flex"
            >
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.href}>
                  {idx > 0 && <span className="text-[var(--text-muted)]">/</span>}
                  <Link
                    href={crumb.href}
                    className={`truncate hover:text-[var(--text-primary)] ${
                      idx === breadcrumbs.length - 1
                        ? "font-semibold text-[var(--text-primary)]"
                        : ""
                    }`}
                  >
                    {crumb.label}
                  </Link>
                </React.Fragment>
              ))}
            </nav>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2">
            {/* Global Search */}
            <div ref={searchRef} className="relative w-44 sm:w-64 md:w-72">
              <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5">
                <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => {
                    setSearchOpen(true);
                    ensureSearchIndex();
                  }}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                    ensureSearchIndex();
                  }}
                  placeholder="Search projects or tickets..."
                  className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {searchOpen && searchQuery.trim() && (
                <div className="absolute right-0 left-0 z-50 mt-1.5 max-h-80 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 shadow-xl">
                  {searchLoading ? (
                    <p className="px-2 py-3 text-xs text-[var(--text-muted)]">
                      Indexing workspace...
                    </p>
                  ) : searchResults.projects.length === 0 &&
                    searchResults.tickets.length === 0 ? (
                    <p className="px-2 py-3 text-xs text-[var(--text-muted)]">
                      No matching projects or tickets.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {searchResults.projects.length > 0 && (
                        <div>
                          <p className="px-2 py-1 text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                            Projects
                          </p>
                          {searchResults.projects.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                setSearchQuery("");
                                router.push(`/projects/${p.id}`);
                              }}
                              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-subtle)]"
                            >
                              <span className="truncate font-medium">
                                {p.name}
                              </span>
                              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                {p.projectKey}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.tickets.length > 0 && (
                        <div>
                          <p className="px-2 py-1 text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                            Tickets
                          </p>
                          {searchResults.tickets.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                setSearchQuery("");
                                router.push(
                                  `/projects/${t.projectId}?tab=board&ticket=${t.id}`
                                );
                              }}
                              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-subtle)]"
                            >
                              <span className="shrink-0 font-mono text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                                {t.key}
                              </span>
                              <span className="truncate">{t.title}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            {/* Notifications Bell */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  const next = !notifOpen;
                  setNotifOpen(next);
                  setProfileOpen(false);
                  if (next) loadRecentNotifications();
                }}
                className="relative rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl sm:w-96">
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Notifications ({unreadCount} unread)
                    </span>
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      Mark all read
                    </button>
                  </div>

                  <div className="max-h-80 divide-y divide-[var(--border-subtle)] overflow-y-auto">
                    {loadingNotifs ? (
                      <div className="p-4 text-center text-xs text-[var(--text-muted)]">
                        Loading notifications...
                      </div>
                    ) : recentNotifications.length === 0 ? (
                      <div className="flex flex-col items-center gap-1.5 p-6 text-center text-xs text-[var(--text-muted)]">
                        <Inbox className="h-5 w-5" />
                        No notifications yet.
                      </div>
                    ) : (
                      recentNotifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => handleMarkRead(n)}
                          className={`flex cursor-pointer items-start justify-between gap-2 px-4 py-3 text-xs transition hover:bg-[var(--bg-subtle)] ${
                            !n.isRead
                              ? "bg-indigo-50/50 dark:bg-indigo-950/20"
                              : ""
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-[var(--text-primary)]">
                              {n.title}
                            </p>
                            {n.message && (
                              <p className="mt-0.5 line-clamp-2 text-[var(--text-secondary)]">
                                {n.message}
                              </p>
                            )}
                            <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                              {new Date(n.createdAt).toLocaleString()}
                            </p>
                          </div>
                          {!n.isRead && (
                            <span
                              title="Unread"
                              className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-600"
                            />
                          )}
                          {n.isRead && (
                            <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-4 py-2 text-center">
                    <Link
                      href="/notifications"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      View all notifications
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* User Profile Dropdown */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setNotifOpen(false);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-indigo-600 text-xs font-semibold text-white"
                aria-label="User menu"
              >
                {(user.name || user.email || "U").charAt(0).toUpperCase()}
              </button>

              {profileOpen && (
                <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl">
                  <div className="border-b border-[var(--border-subtle)] px-4 py-3">
                    <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {user.name || "User"}
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {user.email}
                    </p>
                    <div className="mt-1.5">
                      <GlobalRoleBadge role={user.globalRole} />
                    </div>
                  </div>
                  <div className="p-1.5">
                    <Link
                      href="/settings"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      Settings
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
