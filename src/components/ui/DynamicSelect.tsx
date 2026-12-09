"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, Search, X } from "lucide-react";

export type SelectOption = {
  value: string;
  label: string;
  sublabel?: string;
  colorDot?: string | null;
  disabled?: boolean;
};

type DynamicSelectProps = {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  emptyText?: string;
  loading?: boolean;
  error?: string | null;
  searchable?: boolean;
  clearable?: boolean;
  disabled?: boolean;
  id?: string;
};

export function DynamicSelect({
  label,
  value,
  onChange,
  options,
  placeholder = "Select an option...",
  emptyText = "No records available.",
  loading = false,
  error = null,
  searchable = true,
  clearable = false,
  disabled = false,
  id,
}: DynamicSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q))
    );
  }, [options, query]);

  return (
    <div ref={containerRef} className="relative w-full">
      {label && (
        <label
          htmlFor={id}
          className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
        >
          {label}
        </label>
      )}
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => {
          setOpen((prev) => !prev);
          setQuery("");
        }}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-left text-sm text-[var(--text-primary)] transition hover:border-indigo-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        aria-expanded={open}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {loading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-muted)]" />
              <span className="text-xs text-[var(--text-muted)]">
                Loading options...
              </span>
            </>
          ) : selectedOption ? (
            <>
              {selectedOption.colorDot && (
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: selectedOption.colorDot }}
                />
              )}
              <span className="truncate">{selectedOption.label}</span>
              {selectedOption.sublabel && (
                <span className="truncate text-xs text-[var(--text-muted)]">
                  ({selectedOption.sublabel})
                </span>
              )}
            </>
          ) : (
            <span className="truncate text-[var(--text-muted)]">
              {placeholder}
            </span>
          )}
        </span>

        <span className="flex shrink-0 items-center gap-1">
          {clearable && value && !disabled && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange("");
                }
              }}
              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              aria-label="Clear selection"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
        </span>
      </button>

      {open && (
        <div className="absolute right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl">
          {searchable && options.length > 4 && (
            <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-2.5 py-2">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search..."
                className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>
          )}

          <div className="max-h-56 overflow-y-auto p-1">
            {error ? (
              <div className="px-3 py-3 text-xs text-red-600 dark:text-red-400">
                {error}
              </div>
            ) : loading ? (
              <div className="flex items-center gap-2 px-3 py-3 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading from server...
              </div>
            ) : filteredOptions.length === 0 ? (
              <div className="px-3 py-3 text-center text-xs text-[var(--text-muted)]">
                {emptyText}
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition ${
                      isSelected
                        ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    } disabled:cursor-not-allowed disabled:opacity-50`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {opt.colorDot && (
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: opt.colorDot }}
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate">{opt.label}</p>
                        {opt.sublabel && (
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {opt.sublabel}
                          </p>
                        )}
                      </div>
                    </div>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
