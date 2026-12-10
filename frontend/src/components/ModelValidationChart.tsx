import * as React from "react";
import { useLanguage } from "../context/LanguageContext";

type MetricKey = "f1" | "accuracy" | "roc_auc";

interface BenchmarkRow {
  id: string;
  labelKey: string;
  val: number | null;
  test: number | null;
  tag?: "synthetic" | "rules";
}

interface ModelValidationChartProps {
  metrics: Record<string, any>;
}

export function ModelValidationChart({ metrics }: ModelValidationChartProps) {
  const { t, formatNumber } = useLanguage();
  const [metric, setMetric] = React.useState<MetricKey>("f1");
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);

  const rows: BenchmarkRow[] = React.useMemo(() => {
    const ma = metrics.model_a || {};
    const mb = metrics.model_b || {};
    const sm = metrics.smishing || {};
    const dm = metrics.domain || {};
    const em = metrics.email || {};
    const qm = metrics.quishing || {};
    const sc = metrics.scam_call || {};

    const pick = (obj: any, key: MetricKey, f1Key = "f1"): number | null => {
      if (!obj) return null;
      const val = key === "f1" ? (obj[f1Key] ?? obj.f1) : obj[key];
      return typeof val === "number" && Number.isFinite(val) ? val : null;
    };

    return [
      {
        id: "ma_lr",
        labelKey: "modelhub.validationGraph.models.ma_lr",
        val: pick(ma.candidates?.logistic_regression?.val, metric),
        test: pick(ma.lr_test_metrics, metric),
      },
      {
        id: "ma_rf",
        labelKey: "modelhub.validationGraph.models.ma_rf",
        val: pick(ma.candidates?.random_forest?.val, metric),
        test: pick(ma.browser_export_test_metrics, metric),
      },
      {
        id: "ma_hgb",
        labelKey: "modelhub.validationGraph.models.ma_hgb",
        val: pick(ma.candidates?.hist_gradient_boosting?.val, metric),
        test: pick(ma.test_metrics, metric),
      },
      {
        id: "mb_lr",
        labelKey: "modelhub.validationGraph.models.mb_lr",
        val: pick(mb.candidates?.logistic_regression?.val, metric),
        test: null,
      },
      {
        id: "mb_rf",
        labelKey: "modelhub.validationGraph.models.mb_rf",
        val: pick(mb.candidates?.random_forest?.val, metric),
        test: null,
      },
      {
        id: "mb_hgb",
        labelKey: "modelhub.validationGraph.models.mb_hgb",
        val: pick(mb.candidates?.hist_gradient_boosting?.val, metric),
        test: pick(mb.test_metrics, metric),
      },
      {
        id: "smishing",
        labelKey: "modelhub.validationGraph.models.smishing",
        val: metric === "roc_auc" ? null : pick(sm.val_metrics, metric, "macro_f1"),
        test:
          metric === "roc_auc"
            ? pick(sm.binary_malicious_test, "roc_auc")
            : pick(sm.test_metrics, metric, "macro_f1"),
      },
      {
        id: "quishing_payload",
        labelKey: "modelhub.validationGraph.models.quishing_payload",
        val: pick(qm.payload_model?.val_metrics, metric),
        test: pick(qm.payload_model?.test_metrics, metric),
      },
      {
        id: "quishing_image",
        labelKey: "modelhub.validationGraph.models.quishing_image",
        val: pick(qm.image_model?.val_metrics, metric),
        test: pick(qm.image_model?.test_metrics, metric),
      },
      {
        id: "domain",
        labelKey: "modelhub.validationGraph.models.domain",
        val: null,
        test: metric === "roc_auc" ? null : pick(dm.test_with_suffix, metric, "macro_f1"),
      },
      {
        id: "email_rules",
        labelKey: "modelhub.validationGraph.models.email_rules",
        val: null,
        test: metric === "roc_auc" ? null : pick(em.rule_validation, metric),
        tag: "rules",
      },
      {
        id: "scam_call",
        labelKey: "modelhub.validationGraph.models.scam_call",
        val: null,
        test: pick(sc.cross_set_transfer?.train_english_test_hinglish, metric),
        tag: "synthetic",
      },
    ];
  }, [metrics, metric]);

  const fmtPct = (v: number | null) =>
    v === null
      ? t("modelhub.validationGraph.naLabel")
      : formatNumber(v * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";

  return (
    <div className="sol-surface">
      <div className="sol-chart-header">
        <div>
          <span className="sol-mono">{t("modelhub.validationGraph.eyebrow")}</span>
          <h2 className="sol-chart-title">{t("modelhub.validationGraph.title")}</h2>
          <p className="sol-chart-sub">{t("modelhub.validationGraph.subtitle")}</p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="sol-mono">{t("modelhub.validationGraph.metricLabel")}:</span>
          <div className="sol-seg-wrap" style={{ width: "fit-content" }}>
            {(["f1", "accuracy", "roc_auc"] as MetricKey[]).map((mKey) => (
              <button
                key={mKey}
                type="button"
                className="sol-seg-btn"
                aria-pressed={metric === mKey}
                onClick={() => setMetric(mKey)}
              >
                {t(`modelhub.validationGraph.metrics.${mKey}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="sol-val-legend">
        <span className="sol-val-legend-item">
          <span className="sol-val-swatch sol-swatch-val" />
          {t("modelhub.validationGraph.legendVal")}
        </span>
        <span className="sol-val-legend-item">
          <span className="sol-val-swatch sol-swatch-test" />
          {t("modelhub.validationGraph.legendTest")}
        </span>
      </div>

      <div className="sol-val-rows">
        {rows.map((r) => {
          const isHovered = hoveredId === r.id;
          return (
            <div
              key={r.id}
              className="sol-val-row"
              data-hovered={isHovered ? "true" : undefined}
              onMouseEnter={() => setHoveredId(r.id)}
              onMouseLeave={() => setHoveredId(null)}
            >
              <div className="sol-val-label">
                <span>{t(r.labelKey)}</span>
                {r.tag && (
                  <span className="sol-val-tag">
                    {t(
                      r.tag === "synthetic"
                        ? "modelhub.validationGraph.syntheticTag"
                        : "modelhub.validationGraph.rulesTag"
                    )}
                  </span>
                )}
              </div>

              <div className="sol-val-bars">
                <div className="sol-val-bar-line">
                  <div className="sol-val-track">
                    <div
                      className="sol-val-fill sol-swatch-val"
                      style={{ width: r.val !== null ? `${Math.max(2, r.val * 100)}%` : "0%" }}
                    />
                  </div>
                  <span className="sol-val-num">{fmtPct(r.val)}</span>
                </div>

                <div className="sol-val-bar-line">
                  <div className="sol-val-track">
                    <div
                      className="sol-val-fill sol-swatch-test"
                      style={{ width: r.test !== null ? `${Math.max(2, r.test * 100)}%` : "0%" }}
                    />
                  </div>
                  <span className="sol-val-num">{fmtPct(r.test)}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
