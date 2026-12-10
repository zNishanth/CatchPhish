export type RiskTierKey = "no_risk" | "low_risk" | "suspicious" | "dangerous" | "idle";

export interface RiskTierMeta {
  key: RiskTierKey;
  color: string;
  glow: string;
  bgTint: string;
  minScore: number;
  maxScore: number;
}

export const RISK_TIERS: Record<Exclude<RiskTierKey, "idle">, RiskTierMeta> = {
  no_risk: {
    key: "no_risk",
    color: "#10b981",
    glow: "rgba(16, 185, 129, 0.35)",
    bgTint: "rgba(16, 185, 129, 0.14)",
    minScore: 0,
    maxScore: 14,
  },
  low_risk: {
    key: "low_risk",
    color: "#eab308",
    glow: "rgba(234, 179, 8, 0.35)",
    bgTint: "rgba(234, 179, 8, 0.14)",
    minScore: 15,
    maxScore: 29,
  },
  suspicious: {
    key: "suspicious",
    color: "#f97316",
    glow: "rgba(249, 115, 22, 0.35)",
    bgTint: "rgba(249, 115, 22, 0.15)",
    minScore: 30,
    maxScore: 59,
  },
  dangerous: {
    key: "dangerous",
    color: "#ef4444",
    glow: "rgba(239, 68, 68, 0.38)",
    bgTint: "rgba(239, 68, 68, 0.16)",
    minScore: 60,
    maxScore: 100,
  },
};

export const RISK_LEGEND_ORDER: Array<Exclude<RiskTierKey, "idle">> = [
  "no_risk",
  "low_risk",
  "suspicious",
  "dangerous",
];

/**
 * Aligns backend/offline verdicts and numeric scores (0-100) to the four Risk Gauge tiers.
 */
export function resolveRiskTier(
  score: number | null | undefined,
  verdict?: string | null
): RiskTierKey {
  if (score === null || score === undefined || Number.isNaN(score) || verdict === "unknown") {
    return "idle";
  }
  if (verdict === "safe") return "no_risk";
  if (verdict === "low") return "low_risk";
  if (verdict === "suspicious") return "suspicious";
  if (verdict === "dangerous") return "dangerous";

  if (score >= 60) return "dangerous";
  if (score >= 30) return "suspicious";
  if (score >= 15) return "low_risk";
  return "no_risk";
}
