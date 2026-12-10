import * as React from "react";
import { useLanguage } from "../context/LanguageContext";
import { RISK_LEGEND_ORDER, RISK_TIERS, resolveRiskTier } from "../lib/riskLevels";

interface RiskGaugeProps {
  score: number | null;
  verdict?: string | null;
}

const CX = 140;
const CY = 128;
const R = 96;
const STROKE_W = 18;

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = ((180 - angleDeg) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy - radius * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, radius: number, startPct: number, endPct: number) {
  const startAngle = (startPct / 100) * 180;
  const endAngle = (endPct / 100) * 180;
  const start = polarToCartesian(cx, cy, radius, startAngle);
  const end = polarToCartesian(cx, cy, radius, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function RiskGauge({ score, verdict }: RiskGaugeProps) {
  const { t, formatNumber } = useLanguage();
  const tier = resolveRiskTier(score, verdict);
  const isIdle = tier === "idle" || score === null;
  const clamped = isIdle ? 0 : Math.max(0, Math.min(100, Math.round(score)));
  const activeMeta = tier !== "idle" ? RISK_TIERS[tier] : null;
  const activeColor = activeMeta ? activeMeta.color : "var(--sol-muted)";
  const activeGlow = activeMeta ? activeMeta.glow : "transparent";

  // Needle rotates from -90deg (0%) to +90deg (100%)
  const needleDeg = -90 + (clamped / 100) * 180;
  const filterId = React.useId().replace(/:/g, "");

  return (
    <div
      className="sol-gauge-card"
      style={{
        borderColor: activeMeta ? `${activeMeta.color}44` : "var(--sol-line)",
        boxShadow: activeMeta
          ? `0 0 28px -10px ${activeGlow}, var(--sol-shadow)`
          : "var(--sol-shadow)",
      }}
    >
      <div className="sol-gauge-head">
        <span className="sol-mono">{t("gauge.title")}</span>
        <span
          className="sol-gauge-badge"
          style={{
            color: activeMeta ? activeMeta.color : "var(--sol-muted)",
            background: activeMeta ? activeMeta.bgTint : "var(--sol-panel)",
            borderColor: activeMeta ? `${activeMeta.color}55` : "var(--sol-line2)",
          }}
        >
          <span
            className="sol-gauge-dot"
            style={{ background: activeMeta ? activeMeta.color : "var(--sol-muted)" }}
          />
          {t(`gauge.tiers.${tier}`)}
        </span>
      </div>

      <div className="sol-gauge-svg-wrap" dir="ltr">
        <svg
          viewBox="0 0 280 156"
          className="sol-gauge-svg"
          role="img"
          aria-label={
            isIdle
              ? t("gauge.idleBadge")
              : t("gauge.scaleAria", { score: formatNumber(clamped) })
          }
        >
          <defs>
            <filter id={`glow-${filterId}`} x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor={activeColor} floodOpacity="0.45" />
            </filter>
          </defs>

          {/* 4-tier subtle track segments */}
          <path
            d={describeArc(CX, CY, R, 0, 14.5)}
            fill="none"
            stroke={RISK_TIERS.no_risk.color}
            strokeWidth={STROKE_W}
            strokeOpacity={0.22}
            strokeLinecap="butt"
          />
          <path
            d={describeArc(CX, CY, R, 15.5, 29.5)}
            fill="none"
            stroke={RISK_TIERS.low_risk.color}
            strokeWidth={STROKE_W}
            strokeOpacity={0.22}
            strokeLinecap="butt"
          />
          <path
            d={describeArc(CX, CY, R, 30.5, 59.5)}
            fill="none"
            stroke={RISK_TIERS.suspicious.color}
            strokeWidth={STROKE_W}
            strokeOpacity={0.22}
            strokeLinecap="butt"
          />
          <path
            d={describeArc(CX, CY, R, 60.5, 100)}
            fill="none"
            stroke={RISK_TIERS.dangerous.color}
            strokeWidth={STROKE_W}
            strokeOpacity={0.22}
            strokeLinecap="butt"
          />

          {/* Active filled progress arc */}
          {!isIdle && clamped > 0 && (
            <path
              d={describeArc(CX, CY, R, 0, Math.max(2, clamped))}
              fill="none"
              stroke={activeColor}
              strokeWidth={STROKE_W}
              strokeLinecap="round"
              filter={`url(#glow-${filterId})`}
              style={{ transition: "all 0.55s cubic-bezier(0.22, 1, 0.36, 1)" }}
            />
          )}

          {/* Tick labels: 0, 30, 60, 100 */}
          {[0, 30, 60, 100].map((tick) => {
            const p = polarToCartesian(CX, CY, R + 18, (tick / 100) * 180);
            return (
              <text
                key={tick}
                x={p.x}
                y={p.y + 3}
                textAnchor="middle"
                fontSize="10"
                fill="var(--sol-muted)"
              >
                {formatNumber(tick)}
              </text>
            );
          })}

          {/* Animated Needle */}
          <g
            style={{
              transform: `rotate(${needleDeg}deg)`,
              transformOrigin: `${CX}px ${CY}px`,
              transition: "transform 0.65s cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            <polygon
              points={`${CX - 3.5},${CY} ${CX + 3.5},${CY} ${CX},${CY - (R - 14)}`}
              fill={isIdle ? "var(--sol-muted)" : activeColor}
              opacity={isIdle ? 0.45 : 0.95}
            />
            <circle
              cx={CX}
              cy={CY}
              r="7.5"
              fill="var(--sol-card)"
              stroke={isIdle ? "var(--sol-muted)" : activeColor}
              strokeWidth="3"
            />
          </g>
        </svg>
      </div>

      <div className="sol-gauge-score-row">
        <span
          className="sol-gauge-score"
          style={{ color: isIdle ? "var(--sol-muted)" : activeColor }}
        >
          {isIdle ? t("gauge.idleScore") : formatNumber(clamped)}
        </span>
        {!isIdle && (
          <span className="sol-gauge-outof">
            {t("gauge.scoreOutOf", { max: formatNumber(100) })}
          </span>
        )}
      </div>

      {isIdle && (
        <p className="sol-gauge-idle-hint">{t("gauge.idleHint")}</p>
      )}

      {/* Compact 4-tier legend */}
      <div className="sol-gauge-legend">
        {RISK_LEGEND_ORDER.map((k) => {
          const item = RISK_TIERS[k];
          const active = tier === k;
          return (
            <div
              key={k}
              className="sol-gauge-legend-item"
              data-active={active ? "true" : undefined}
            >
              <span className="sol-gauge-dot" style={{ background: item.color }} />
              <span>{t(`gauge.tiers.${k}`)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
