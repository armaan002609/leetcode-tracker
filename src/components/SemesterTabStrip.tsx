"use client";

import React from "react";
import { formatSemesterTabLabel, isSameSemester } from "@/lib/semester";

export interface SemesterTabOption {
  value: string;
  label?: string;
  count?: number;
  isCurrent?: boolean;
}

interface SemesterTabStripProps {
  tabs: SemesterTabOption[];
  activeValue: string;
  onSelect: (value: string) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export default function SemesterTabStrip({
  tabs,
  activeValue,
  onSelect,
  title,
  subtitle,
  compact = false,
}: SemesterTabStripProps) {
  const isTabActive = (tabValue: string) => {
    if (tabValue === activeValue) return true;
    if (tabValue !== "all" && activeValue !== "all") {
      return isSameSemester(tabValue, activeValue);
    }
    return false;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? "10px" : "12px", width: "100%" }}>
      {title && (
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
          <div>
            <h3
              style={{
                margin: 0,
                fontSize: compact ? "1.02rem" : "1.12rem",
                fontWeight: 700,
                color: "var(--foreground)",
                paddingBottom: "6px",
                borderBottom: "2.5px solid var(--primary)",
                display: "inline-block",
              }}
            >
              {title}
            </h3>
          </div>
          {subtitle && (
            <span style={{ fontSize: "0.78rem", color: "var(--muted)", fontWeight: 500 }}>
              {subtitle}
            </span>
          )}
        </div>
      )}

      <div
        role="tablist"
        aria-label={title || "Semester selector"}
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: compact ? "8px" : "10px",
          alignItems: "center",
        }}
      >
        {tabs.map((tab) => {
          const active = isTabActive(tab.value);
          const displayLabel = tab.label || formatSemesterTabLabel(tab.value);

          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(tab.value)}
              title={tab.isCurrent ? `${displayLabel} (Current Semester)` : displayLabel}
              style={{
                position: "relative",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                minWidth: compact ? "74px" : "92px",
                padding: compact ? "7px 14px" : "9px 18px",
                borderRadius: "6px",
                border: active ? "1px solid var(--primary)" : "1px solid var(--surface-border)",
                background: active ? "var(--primary)" : "var(--surface)",
                color: active ? "#ffffff" : "var(--muted)",
                fontSize: compact ? "0.76rem" : "0.8rem",
                fontWeight: active ? 700 : 600,
                letterSpacing: "0.04em",
                cursor: "pointer",
                transition: "all 0.15s ease",
                boxShadow: active ? "0 2px 6px rgba(159, 18, 57, 0.22)" : "0 1px 2px rgba(0, 0, 0, 0.03)",
              }}
            >
              <span>{displayLabel}</span>
              {typeof tab.count === "number" && (
                <span
                  style={{
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    padding: "1px 6px",
                    borderRadius: "999px",
                    background: active ? "rgba(255, 255, 255, 0.22)" : "rgba(100, 116, 139, 0.12)",
                    color: active ? "#ffffff" : "var(--muted)",
                  }}
                >
                  {tab.count}
                </span>
              )}
              {tab.isCurrent && (
                <span
                  aria-label="Current semester"
                  style={{
                    width: "6px",
                    height: "6px",
                    borderRadius: "50%",
                    background: active ? "#fde047" : "#10b981",
                    flexShrink: 0,
                  }}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
