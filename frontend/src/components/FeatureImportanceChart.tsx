import * as React from "react";
import { useLanguage } from "../context/LanguageContext";

interface FeatureImportanceChartProps {
  modelAFeatures: Record<string, number>;
  modelBFeatures: Record<string, number>;
}

export function FeatureImportanceChart({
  modelAFeatures,
  modelBFeatures,
}: FeatureImportanceChartProps) {
  const { t, formatNumber, translateFeature } = useLanguage();
  const [suite, setSuite] = React.useState<"a" | "b">("a");

  const entries = React.useMemo(() => {
    const src = suite === "a" ? modelAFeatures : modelBFeatures;
    return Object.entries(src || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
  }, [suite, modelAFeatures, modelBFeatures]);

  const maxVal = React.useMemo(
    () => Math.max(0.001, ...entries.map(([, v]) => v)),
    [entries]
  );

  return (
    <div className="sol-surface">
      <div className="sol-chart-header">
        <div>
          <span className="sol-mono">{t("modelhub.featureImportance.eyebrow")}</span>
          <h2 className="sol-chart-title">{t("modelhub.featureImportance.title")}</h2>
        </div>
        <div className="sol-seg-wrap" style={{ width: "fit-content" }}>
          <button
            type="button"
            className="sol-seg-btn"
            aria-pressed={suite === "a"}
            onClick={() => setSuite("a")}
          >
            {t("modelhub.featureImportance.modelABtn")}
          </button>
          <button
            type="button"
            className="sol-seg-btn"
            aria-pressed={suite === "b"}
            onClick={() => setSuite("b")}
          >
            {t("modelhub.featureImportance.modelBBtn")}
          </button>
        </div>
      </div>

      <div className="sol-fi-list" aria-label={t("modelhub.featureImportance.importanceLabel")}>
        {entries.map(([key, val]) => {
          const pct = Math.max(4, Math.round((val / maxVal) * 100));
          return (
            <div key={key} className="sol-fi-row">
              <div className="sol-fi-label" title={translateFeature(key)}>
                {translateFeature(key)}
              </div>
              <div className="sol-fi-track">
                <div className="sol-fi-fill" style={{ width: `${pct}%` }} />
              </div>
              <div className="sol-fi-val">
                {formatNumber(val, { minimumFractionDigits: 4, maximumFractionDigits: 4 })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
