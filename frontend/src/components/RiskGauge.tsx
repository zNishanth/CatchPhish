import * as React from "react";
import { getRiskLevel, RISK_LEVELS } from "../lib/riskLevels";

interface RiskGaugeProps {
  score: number | null;
  loading?: boolean;
  error?: string | null;
}

export function RiskGauge({ score, loading = false, error = null }: RiskGaugeProps) {
  const active = score !== null ? Math.max(0, Math.min(100, Math.round(score))) : null;
  const level = active !== null ? getRiskLevel(active) : null;
  const angle = active !== null ? -90 + (active / 100) * 180 : -90;

  return (
    <div className="sol-surface" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div className="sol-mono" style={{ marginBottom: 8 }}>Risk Gauge</div>
      <svg
        viewBox="0 0 220 130"
        width="100%"
        style={{ maxWidth: 240, overflow: "visible" }}
        role="img"
        aria-label={active !== null && level ? `Risk level: ${level.label}, ${active} percent` : "Risk gauge idle"}
      >
        {/* 4 coloured zones */}
        <path d="M 20 110 A 90 90 0 0 1 46.36 46.36" fill="none" stroke={RISK_LEVELS[0].color} strokeWidth="14" strokeOpacity={active === null ? 0.25 : 0.9} />
        <path d="M 46.36 46.36 A 90 90 0 0 1 110 20" fill="none" stroke={RISK_LEVELS[1].color} strokeWidth="14" strokeOpacity={active === null ? 0.25 : 0.9} />
        <path d="M 110 20 A 90 90 0 0 1 173.64 46.36" fill="none" stroke={RISK_LEVELS[2].color} strokeWidth="14" strokeOpacity={active === null ? 0.25 : 0.9} />
        <path d="M 173.64 46.36 A 90 90 0 0 1 200 110" fill="none" stroke={RISK_LEVELS[3].color} strokeWidth="14" strokeOpacity={active === null ? 0.25 : 0.9} />

        {/* Needle */}
        <g
          style={{
            transform: `rotate(${angle}deg)`,
            transformOrigin: "110px 110px",
            transition: "transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          <line x1="110" y1="110" x2="110" y2="32" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          <circle cx="110" cy="110" r="6" fill="currentColor" />
        </g>
      </svg>

      {loading ? (
        <div style={{ fontSize: 13, color: "var(--sol-soft)", marginTop: 4 }}>Analyzing…</div>
      ) : error ? (
        <div style={{ fontSize: 13, color: "#d93025", marginTop: 4 }}>Analysis failed</div>
      ) : active !== null && level ? (
        <div style={{ textAlign: "center", marginTop: 4 }}>
          <div style={{ fontSize: 28, fontWeight: 700, color: level.color, lineHeight: 1.1 }}>{active}%</div>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: level.color }}>{level.label}</div>
        </div>
      ) : (
        <div style={{ fontSize: 12.5, color: "var(--sol-soft)", textAlign: "center", marginTop: 6 }}>
          Run an analysis to see the risk level
        </div>
      )}

      {/* 4-level legend */}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 14, fontSize: 11 }}>
        {RISK_LEVELS.map((lvl) => (
          <span key={lvl.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: lvl.color, display: "inline-block" }} />
            <span>{lvl.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
