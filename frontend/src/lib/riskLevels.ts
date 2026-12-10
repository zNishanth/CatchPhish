export interface RiskLevelDef {
  id: "safe" | "low" | "medium" | "high";
  label: string;
  min: number;
  max: number;
  color: string;
}

export const RISK_LEVELS: RiskLevelDef[] = [
  { id: "safe", label: "Safe", min: 0, max: 25, color: "#188038" },
  { id: "low", label: "Low Risk", min: 25, max: 50, color: "#eab308" },
  { id: "medium", label: "Medium Risk", min: 50, max: 75, color: "#f97316" },
  { id: "high", label: "High Risk", min: 75, max: 100, color: "#d93025" },
];

export function getRiskLevel(score: number): RiskLevelDef {
  const s = Math.max(0, Math.min(100, score));
  if (s < 25) return RISK_LEVELS[0];
  if (s < 50) return RISK_LEVELS[1];
  if (s < 75) return RISK_LEVELS[2];
  return RISK_LEVELS[3];
}
