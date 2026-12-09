export const ACTIVE_WORKLOAD_STATUSES = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
] as const;

export type DeveloperWorkloadCandidate = {
  userId: string;
  name: string | null;
  email: string | null;
  activeTicketCount: number;
  lastAssignedAt: Date | string | null;
};

export type RankedDeveloper = DeveloperWorkloadCandidate & {
  workloadLevel: "Low" | "Medium" | "High";
};

export function classifyWorkloadLevel(
  activeTicketCount: number
): "Low" | "Medium" | "High" {
  if (activeTicketCount >= 5) return "High";
  if (activeTicketCount >= 3) return "Medium";
  return "Low";
}

function toEpochMs(value: Date | string | null): number {
  if (!value) return -1;
  const ts = typeof value === "string" ? Date.parse(value) : value.getTime();
  return Number.isFinite(ts) ? ts : -1;
}

/**
 * Deterministically selects the eligible DEVELOPER with the lowest active
 * workload count in the current project. Ties break fairly by least-recently
 * assigned developer (never-assigned first), then stable userId ordering.
 */
export function selectLeastBusyDeveloper(
  candidates: DeveloperWorkloadCandidate[]
): DeveloperWorkloadCandidate | null {
  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    if (a.activeTicketCount !== b.activeTicketCount) {
      return a.activeTicketCount - b.activeTicketCount;
    }
    const aAssigned = toEpochMs(a.lastAssignedAt);
    const bAssigned = toEpochMs(b.lastAssignedAt);
    if (aAssigned !== bAssigned) {
      return aAssigned - bAssigned;
    }
    return a.userId.localeCompare(b.userId);
  });

  return sorted[0];
}
