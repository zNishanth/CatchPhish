from django.urls import path
from . import views

urlpatterns = [
    path("health/", views.HealthView.as_view(), name="health"),
    path("signup/", views.SignUPView.as_view(), name="signup"),
    path("scan/", views.ScanView.as_view(), name="scan"),            # FAST, used by the Gmail extension
    path("detect/", views.DetectView.as_view(), name="detect"),      # DEEP (ML + network features)
    path("analyze/", views.AnalyzeView.as_view(), name="analyze"),   # MULTI-VECTOR analyzer
    path("feed/", views.FeedView.as_view(), name="feed"),            # Live scan feed JSON
    path("feed/stream/", views.FeedStreamView.as_view(), name="feed-stream"),  # Live scan SSE
    path("models/", views.ModelsHubView.as_view(), name="models-hub"),
    path("models/retrain/", views.RetrainView.as_view(), name="models-retrain"),
    path("blocklist/", views.BlocklistView.as_view(), name="blocklist"),
    path("report/", views.ReportView.as_view(), name="report"),
    path("chain-report/", views.ChainReportView.as_view(), name="chain-report"),
    path("chain-check/", views.ChainCheckView.as_view(), name="chain-check"),
    path("stats/", views.StatsUserView.as_view(), name="stats"),
]
