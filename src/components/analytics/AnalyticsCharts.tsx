"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";

export type DonutSegment = {
  key: string;
  label: string;
  value: number;
  color: string;
};

export function DonutBreakdownChart({
  title,
  subtitle,
  segments,
  centerLabel = "Total",
  emptyText = "No records available yet.",
}: {
  title: string;
  subtitle?: string;
  segments: DonutSegment[];
  centerLabel?: string;
  emptyText?: string;
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const total = useMemo(
    () => segments.reduce((sum, s) => sum + s.value, 0),
    [segments]
  );

  const activeSegment = segments.find((s) => s.key === hoveredKey) ?? null;

  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const computedArcs = useMemo(() => {
    if (total === 0) return [];
    let offsetAcc = 0;
    return segments
      .filter((s) => s.value > 0)
      .map((seg) => {
        const fraction = seg.value / total;
        const dash = fraction * circumference;
        const offset = -offsetAcc;
        offsetAcc += dash;
        return {
          ...seg,
          dash,
          offset,
          pct: Math.round(fraction * 100),
        };
      });
  }, [segments, total, circumference]);

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          {title}
        </h3>
        {subtitle && (
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {subtitle}
          </p>
        )}
      </div>

      {total === 0 ? (
        <p className="py-8 text-center text-xs text-[var(--text-muted)]">
          {emptyText}
        </p>
      ) : (
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
          <div className="relative h-40 w-40 shrink-0">
            <svg viewBox="0 0 150 150" className="h-full w-full -rotate-90">
              <circle
                cx="75"
                cy="75"
                r={radius}
                fill="none"
                stroke="var(--bg-subtle)"
                strokeWidth="18"
              />
              {computedArcs.map((arc) => {
                const isActive = hoveredKey === arc.key;
                return (
                  <circle
                    key={arc.key}
                    cx="75"
                    cy="75"
                    r={radius}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth={isActive ? "22" : "18"}
                    strokeDasharray={`${arc.dash} ${circumference}`}
                    strokeDashoffset={arc.offset}
                    className="cursor-pointer transition-all duration-200"
                    onMouseEnter={() => setHoveredKey(arc.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  />
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-xl font-bold text-[var(--text-primary)]">
                {activeSegment ? activeSegment.value : total}
              </span>
              <span className="max-w-[84px] truncate text-[10px] font-medium text-[var(--text-secondary)]">
                {activeSegment ? `${activeSegment.label}` : centerLabel}
              </span>
            </div>
          </div>

          <div className="w-full flex-1 space-y-2">
            {segments.map((seg) => {
              const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
              return (
                <div
                  key={seg.key}
                  onMouseEnter={() => setHoveredKey(seg.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className={`flex items-center justify-between rounded-lg px-2 py-1 text-xs transition ${
                    hoveredKey === seg.key
                      ? "bg-[var(--bg-subtle)]"
                      : ""
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="font-medium text-[var(--text-primary)]">
                      {seg.label}
                    </span>
                  </div>
                  <span className="font-mono text-[var(--text-secondary)]">
                    {seg.value} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export type TrendPoint = {
  date: string;
  primary: number;
  secondary: number;
  tertiary?: number;
};

export function TrendAreaChart({
  title,
  subtitle,
  data,
  primaryLabel,
  secondaryLabel,
  tertiaryLabel,
  primaryColor = "#4f46e5",
  secondaryColor = "#10b981",
  tertiaryColor = "#f59e0b",
}: {
  title: string;
  subtitle?: string;
  data: TrendPoint[];
  primaryLabel: string;
  secondaryLabel: string;
  tertiaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  tertiaryColor?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 560;
  const height = 190;
  const padX = 28;
  const padY = 20;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const maxY = useMemo(() => {
    let m = 4;
    for (const d of data) {
      m = Math.max(m, d.primary, d.secondary, d.tertiary ?? 0);
    }
    return m;
  }, [data]);

  const getCoord = (idx: number, val: number) => {
    const x =
      data.length > 1 ? padX + (idx / (data.length - 1)) * innerW : padX + innerW / 2;
    const y = padY + innerH - (val / maxY) * innerH;
    return { x, y };
  };

  const buildPath = (getter: (d: TrendPoint) => number) =>
    data
      .map((d, i) => {
        const { x, y } = getCoord(i, getter(d));
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  const buildAreaPath = (getter: (d: TrendPoint) => number) => {
    if (data.length === 0) return "";
    const line = buildPath(getter);
    const last = getCoord(data.length - 1, getter(data[data.length - 1]));
    const first = getCoord(0, getter(data[0]));
    const bottom = (padY + innerH).toFixed(1);
    return `${line} L${last.x.toFixed(1)},${bottom} L${first.x.toFixed(1)},${bottom} Z`;
  };

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {title}
          </h3>
          {subtitle && (
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: primaryColor }}
            />
            {primaryLabel}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: secondaryColor }}
            />
            {secondaryLabel}
          </span>
          {tertiaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: tertiaryColor }}
              />
              {tertiaryLabel}
            </span>
          )}
        </div>
      </div>

      {data.length === 0 ? (
        <p className="py-10 text-center text-xs text-[var(--text-muted)]">
          No activity recorded in this window.
        </p>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-48 w-full overflow-visible"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Horizontal grid lines */}
            {[0, 0.5, 1].map((ratio) => {
              const y = padY + innerH - ratio * innerH;
              const labelVal = Math.round(maxY * ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={padX}
                    y1={y}
                    x2={width - padX}
                    y2={y}
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padX - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-[var(--text-muted)] text-[10px]"
                  >
                    {labelVal}
                  </text>
                </g>
              );
            })}

            {/* Area fills */}
            <path
              d={buildAreaPath((d) => d.primary)}
              fill={primaryColor}
              fillOpacity={0.12}
            />
            <path
              d={buildAreaPath((d) => d.secondary)}
              fill={secondaryColor}
              fillOpacity={0.12}
            />

            {/* Lines */}
            <path
              d={buildPath((d) => d.primary)}
              fill="none"
              stroke={primaryColor}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d={buildPath((d) => d.secondary)}
              fill="none"
              stroke={secondaryColor}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {tertiaryLabel && (
              <path
                d={buildPath((d) => d.tertiary ?? 0)}
                fill="none"
                stroke={tertiaryColor}
                strokeWidth="2"
                strokeDasharray="4 2"
                strokeLinecap="round"
              />
            )}

            {/* Hover vertical guide & hit targets */}
            {hoverIdx !== null && data[hoverIdx] && (
              <line
                x1={getCoord(hoverIdx, 0).x}
                y1={padY}
                x2={getCoord(hoverIdx, 0).x}
                y2={padY + innerH}
                stroke="var(--text-muted)"
                strokeDasharray="2 2"
              />
            )}

            {data.map((d, i) => {
              const p1 = getCoord(i, d.primary);
              const p2 = getCoord(i, d.secondary);
              const slotW = data.length > 1 ? innerW / (data.length - 1) : innerW;
              return (
                <g key={d.date}>
                  {(i === 0 ||
                    i === Math.floor(data.length / 2) ||
                    i === data.length - 1) && (
                    <text
                      x={p1.x}
                      y={height - 2}
                      textAnchor="middle"
                      className="fill-[var(--text-muted)] text-[10px]"
                    >
                      {d.date.slice(5)}
                    </text>
                  )}
                  <circle
                    cx={p1.x}
                    cy={p1.y}
                    r={hoverIdx === i ? 4.5 : 2.5}
                    fill={primaryColor}
                  />
                  <circle
                    cx={p2.x}
                    cy={p2.y}
                    r={hoverIdx === i ? 4.5 : 2.5}
                    fill={secondaryColor}
                  />
                  <rect
                    x={p1.x - slotW / 2}
                    y={padY}
                    width={slotW}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHoverIdx(i)}
                  />
                </g>
              );
            })}
          </svg>

          <div className="mt-2 flex min-h-[24px] items-center justify-between rounded-lg bg-[var(--bg-subtle)] px-3 py-1 text-[11px] text-[var(--text-secondary)]">
            {hovered ? (
              <>
                <span className="font-mono font-medium text-[var(--text-primary)]">
                  {hovered.date}
                </span>
                <span>
                  {primaryLabel}: <strong>{hovered.primary}</strong> ·{" "}
                  {secondaryLabel}: <strong>{hovered.secondary}</strong>
                  {tertiaryLabel
                    ? ` · ${tertiaryLabel}: ${hovered.tertiary ?? 0}`
                    : ""}
                </span>
              </>
            ) : (
              <span>Hover any point on the chart to inspect daily counts.</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export type ProjectBarDatum = {
  id: string;
  key: string;
  name: string;
  done: number;
  inProgress: number;
  todo: number;
  overdue: number;
  total: number;
  completionRate: number;
  href?: string;
};

export function ProjectProgressBarChart({
  title,
  subtitle,
  projects,
  emptyText = "No projects available.",
}: {
  title: string;
  subtitle?: string;
  projects: ProjectBarDatum[];
  emptyText?: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {title}
          </h3>
          {subtitle && (
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
            Done
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs bg-indigo-500" />
            Active
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs bg-slate-400/60" />
            Backlog/Todo
          </span>
        </div>
      </div>

      {projects.length === 0 ? (
        <p className="py-8 text-center text-xs text-[var(--text-muted)]">
          {emptyText}
        </p>
      ) : (
        <div className="space-y-3.5">
          {projects.map((p) => {
            const denom = Math.max(1, p.total);
            const donePct = Math.round((p.done / denom) * 100);
            const activePct = Math.round((p.inProgress / denom) * 100);
            const todoPct = Math.max(0, 100 - donePct - activePct);
            return (
              <div key={p.id} className="space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                      {p.key}
                    </span>
                    {p.href ? (
                      <Link
                        href={p.href}
                        className="truncate font-medium text-[var(--text-primary)] hover:text-indigo-600 hover:underline"
                      >
                        {p.name}
                      </Link>
                    ) : (
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {p.name}
                      </span>
                    )}
                    {p.overdue > 0 && (
                      <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-600 dark:text-red-400">
                        {p.overdue} overdue
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)]">
                    {p.done}/{p.total} done ({p.completionRate}%)
                  </span>
                </div>

                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  {p.total > 0 && (
                    <>
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${donePct}%` }}
                        title={`Done: ${p.done}`}
                      />
                      <div
                        className="h-full bg-indigo-500 transition-all"
                        style={{ width: `${activePct}%` }}
                        title={`In Progress / Review: ${p.inProgress}`}
                      />
                      <div
                        className="h-full bg-slate-400/50 transition-all"
                        style={{ width: `${todoPct}%` }}
                        title={`Todo / Backlog: ${p.todo}`}
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
