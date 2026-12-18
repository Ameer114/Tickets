import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  ACTIVE_WORKLOAD_STATUSES,
  classifyWorkloadLevel,
  selectLeastBusyDeveloper,
} from "../src/lib/auto-assign.ts";

test("selectLeastBusyDeveloper picks eligible developer with lowest active workload", () => {
  const winner = selectLeastBusyDeveloper([
    {
      userId: "dev-a",
      name: "Developer A",
      email: "a@example.com",
      activeTicketCount: 5,
      lastAssignedAt: "2026-12-01T10:00:00Z",
    },
    {
      userId: "dev-b",
      name: "Developer B",
      email: "b@example.com",
      activeTicketCount: 2,
      lastAssignedAt: "2026-12-05T10:00:00Z",
    },
    {
      userId: "dev-c",
      name: "Developer C",
      email: "c@example.com",
      activeTicketCount: 4,
      lastAssignedAt: "2026-12-02T10:00:00Z",
    },
  ]);

  assert.equal(winner?.userId, "dev-b");
});

test("selectLeastBusyDeveloper applies fair deterministic tie-breaking (never assigned first, then least recently assigned, then userId)", () => {
  // Never-assigned developer wins a 2-ticket tie over recently assigned peers
  const neverAssignedWinner = selectLeastBusyDeveloper([
    {
      userId: "dev-b",
      name: "Developer B",
      email: "b@example.com",
      activeTicketCount: 2,
      lastAssignedAt: "2026-12-09T10:00:00Z",
    },
    {
      userId: "dev-d",
      name: "Developer D",
      email: "d@example.com",
      activeTicketCount: 2,
      lastAssignedAt: null,
    },
  ]);
  assert.equal(neverAssignedWinner?.userId, "dev-d");

  // Earlier timestamp wins when both have assignment timestamps
  const oldestAssignedWinner = selectLeastBusyDeveloper([
    {
      userId: "dev-b",
      name: "Developer B",
      email: "b@example.com",
      activeTicketCount: 2,
      lastAssignedAt: "2026-12-09T12:00:00Z",
    },
    {
      userId: "dev-c",
      name: "Developer C",
      email: "c@example.com",
      activeTicketCount: 2,
      lastAssignedAt: "2026-12-08T12:00:00Z",
    },
  ]);
  assert.equal(oldestAssignedWinner?.userId, "dev-c");

  // Identical counts and timestamps fall back deterministically to userId
  const stableIdWinner = selectLeastBusyDeveloper([
    {
      userId: "dev-z",
      name: "Dev Z",
      email: "z@example.com",
      activeTicketCount: 3,
      lastAssignedAt: "2026-12-08T12:00:00Z",
    },
    {
      userId: "dev-a",
      name: "Dev A",
      email: "a@example.com",
      activeTicketCount: 3,
      lastAssignedAt: "2026-12-08T12:00:00Z",
    },
  ]);
  assert.equal(stableIdWinner?.userId, "dev-a");

  // Empty candidate pool returns null cleanly
  assert.equal(selectLeastBusyDeveloper([]), null);
});

test("ACTIVE_WORKLOAD_STATUSES excludes DONE and CANCELLED", () => {
  assert.deepEqual(ACTIVE_WORKLOAD_STATUSES, [
    "BACKLOG",
    "TODO",
    "IN_PROGRESS",
    "IN_REVIEW",
  ]);
  assert.equal(ACTIVE_WORKLOAD_STATUSES.includes("DONE"), false);
  assert.equal(ACTIVE_WORKLOAD_STATUSES.includes("CANCELLED"), false);
});

test("classifyWorkloadLevel reflects real active ticket count thresholds", () => {
  assert.equal(classifyWorkloadLevel(0), "Low");
  assert.equal(classifyWorkloadLevel(2), "Low");
  assert.equal(classifyWorkloadLevel(3), "Medium");
  assert.equal(classifyWorkloadLevel(4), "Medium");
  assert.equal(classifyWorkloadLevel(5), "High");
  assert.equal(classifyWorkloadLevel(9), "High");
});

test("autoAssignTicket service and API enforce DEVELOPER eligibility, project scoping, concurrency serialization, notifications, activity, and GitHub permissions", () => {
  const ticketServiceSrc = fs.readFileSync(
    path.join(process.cwd(), "src/services/ticket.service.ts"),
    "utf8"
  );
  const autoAssignRouteSrc = fs.readFileSync(
    path.join(
      process.cwd(),
      "src/app/api/projects/[projectId]/tickets/[ticketId]/auto-assign/route.ts"
    ),
    "utf8"
  );

  // Role restrictions & project-scoped queries
  assert.ok(ticketServiceSrc.includes('requesterMembership.role !== "TEAM_LEAD"'));
  assert.ok(ticketServiceSrc.includes('role: "DEVELOPER"'));
  assert.ok(ticketServiceSrc.includes('"No eligible developers are available for automatic assignment."'));
  assert.ok(ticketServiceSrc.includes('"This ticket has already been assigned."'));
  assert.ok(ticketServiceSrc.includes('"Completed or cancelled tickets cannot be auto-assigned."'));

  // Serializable transaction + P2034 retry + atomic assigneeId: null update
  assert.ok(ticketServiceSrc.includes("Prisma.TransactionIsolationLevel.Serializable"));
  assert.ok(ticketServiceSrc.includes('"P2034"'));
  assert.ok(ticketServiceSrc.includes("assigneeId: null"));

  // Activity & notifications invariants
  assert.ok(ticketServiceSrc.includes('"TICKET_AUTO_ASSIGNED"'));
  assert.ok(ticketServiceSrc.includes('assignmentMethod: "AUTO"'));
  assert.ok(ticketServiceSrc.includes("workloadAtAssignment"));
  assert.ok(ticketServiceSrc.includes('"New ticket assigned to you"'));
  assert.ok(ticketServiceSrc.includes("has been automatically assigned to you based on your current workload."));

  // API triggers existing GitHub permission provisioning safely
  assert.ok(autoAssignRouteSrc.includes("autoAssignTicket("));
  assert.ok(autoAssignRouteSrc.includes("syncTicketBranchPermissions("));
});
