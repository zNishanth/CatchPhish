import * as React from "react";
import { FeedEvent, useBackend } from "../context/BackendContext";
import { useLanguage } from "../context/LanguageContext";

const FEED_FILTERS = ["all", "dangerous", "suspicious", "low", "safe"] as const;

export function LiveFeedPage() {
  const { online, backendUrl, localFeed } = useBackend();
  const {
    t,
    formatTime,
    formatNumber,
    translateVector,
    translateVerdict,
    translateReason,
  } = useLanguage();
  const [events, setEvents] = React.useState<FeedEvent[]>([]);
  const [filter, setFilter] = React.useState<string>("all");
  const [sseConnected, setSseConnected] = React.useState(false);

  React.useEffect(() => {
    if (!online) {
      setSseConnected(false);
      setEvents(localFeed);
      return;
    }

    let es: EventSource | null = null;
    fetch(`${backendUrl}/api/feed/?limit=50`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.events) setEvents(d.events);
      })
      .catch(() => {});

    try {
      es = new EventSource(`${backendUrl}/api/feed/stream/`);
      es.addEventListener("snapshot", (ev) => {
        setSseConnected(true);
        const parsed = JSON.parse((ev as MessageEvent).data);
        if (Array.isArray(parsed.events)) setEvents(parsed.events);
      });
      es.addEventListener("scan", (ev) => {
        setSseConnected(true);
        const item = JSON.parse((ev as MessageEvent).data) as FeedEvent;
        setEvents((prev) => [item, ...prev.filter((x) => x.id !== item.id)].slice(0, 100));
      });
      es.onerror = () => setSseConnected(false);
    } catch {
      setSseConnected(false);
    }

    return () => {
      if (es) es.close();
    };
  }, [online, backendUrl, localFeed]);

  const rows = (online && events.length ? events : localFeed).filter(
    (e) => filter === "all" || e.verdict === filter
  );

  return (
    <section className="sol-sec">
      <div className="sol-wrap">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 18,
          }}
        >
          <div>
            <span className="sol-mono">{t("feed.eyebrow")}</span>
            <h1 className="sol-h2" style={{ marginTop: 4 }}>
              {t("feed.title")}
            </h1>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span className="sol-status-chip">
              <span className={`sol-status-dot ${sseConnected ? "online" : "offline"}`} />
              <span>
                {sseConnected
                  ? t("feed.sseConnected")
                  : online
                  ? t("feed.backendPolling")
                  : t("feed.localFeed")}
              </span>
            </span>
          </div>
        </div>

        <div className="sol-surface">
          <div className="sol-seg-wrap" style={{ marginBottom: 16 }}>
            {FEED_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                className="sol-seg-btn"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {t(`feed.filters.${f}`)}
              </button>
            ))}
          </div>

          {rows.length === 0 ? (
            <p style={{ color: "var(--sol-muted)", fontSize: 13.5 }}>{t("feed.emptyState")}</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="sol-table">
                <thead>
                  <tr>
                    <th>{t("feed.headers.time")}</th>
                    <th>{t("feed.headers.vector")}</th>
                    <th>{t("feed.headers.target")}</th>
                    <th>{t("feed.headers.verdict")}</th>
                    <th>{t("feed.headers.score")}</th>
                    <th>{t("feed.headers.topReason")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((ev) => (
                    <tr key={String(ev.id)}>
                      <td style={{ whiteSpace: "nowrap", fontSize: 12, color: "var(--sol-muted)" }}>
                        {formatTime(ev.timestamp)}
                      </td>
                      <td>
                        <span className="sol-mono">{translateVector(ev.vector)}</span>
                      </td>
                      <td
                        style={{
                          maxWidth: 280,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          fontFamily: "var(--sol-mono)",
                          fontSize: 11.5,
                        }}
                      >
                        {ev.target}
                      </td>
                      <td>
                        <span className={`sol-verdict-pill sol-verdict-${ev.verdict}`}>
                          {translateVerdict(ev.verdict)}
                        </span>
                      </td>
                      <td>
                        <strong>{formatNumber(ev.score)}</strong>
                      </td>
                      <td style={{ fontSize: 12.5, color: "var(--sol-soft)" }}>
                        {ev.reasons && ev.reasons[0]
                          ? translateReason(ev.reasons[0])
                          : t("feed.noReason")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
