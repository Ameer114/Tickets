import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("analytics helpers: risk classification and RBAC/audit invariants", () => {
  const analyticsSrc = fs.readFileSync(
    path.join(process.cwd(), "src/services/analytics.service.ts"),
    "utf8"
  );
  const chartsSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/analytics/AnalyticsCharts.tsx"),
    "utf8"
  );

  // Strict authorization checks
  assert.ok(analyticsSrc.includes('admin.globalRole !== "PLATFORM_ADMIN"'));
  assert.ok(analyticsSrc.includes('role: { in: ["TEACHER", "TEAM_LEAD"] }'));
  assert.ok(analyticsSrc.includes('!["TEACHER", "TEAM_LEAD"].includes(teacherMembership.role)'));
  assert.ok(analyticsSrc.includes('"TEACHER_WARNING_SENT"'));
  assert.ok(analyticsSrc.includes("createNotification("));

  // Charts must never generate random data
  assert.equal(chartsSrc.includes("Math.random"), false);
  assert.equal(analyticsSrc.includes("Math.random"), false);
});

test("API routes exist for admin analytics, teacher analytics, and student warnings", () => {
  const requiredFiles = [
    "src/app/api/admin/analytics/route.ts",
    "src/app/api/teacher/analytics/route.ts",
    "src/app/api/teacher/warnings/route.ts",
    "src/app/(app)/admin/page.tsx",
    "src/app/(app)/admin/projects/page.tsx",
    "src/app/(app)/teacher/page.tsx",
  ];
  for (const rel of requiredFiles) {
    assert.ok(fs.existsSync(path.join(process.cwd(), rel)), `Missing ${rel}`);
  }
});
