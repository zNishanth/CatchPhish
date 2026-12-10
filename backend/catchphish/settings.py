import os
from pathlib import Path
from datetime import timedelta

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
# The original never loaded backend/.env, so every os.getenv() silently used its default.
load_dotenv(BASE_DIR / ".env")

SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "dev-secret-key-replace-in-production")
if SECRET_KEY.startswith("dev-secret") and os.getenv("DEBUG", "True") != "True":
    raise RuntimeError("Set DJANGO_SECRET_KEY in .env before running with DEBUG=False")
DEBUG = os.getenv("DEBUG", "True") == "True"
ALLOWED_HOSTS = [h.strip() for h in os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",") if h.strip()]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "rest_framework_simplejwt",
    "corsheaders",
    "api",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "catchphish.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "catchphish.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_USER_MODEL = "api.User"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
    # Public endpoints are rate-limited (per IP). Scopes are used by the views below.
    "DEFAULT_THROTTLE_CLASSES": (
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ),
    "DEFAULT_THROTTLE_RATES": {
        "anon": "300/min",
        "user": "600/min",
        "scan": "120/min",     # /api/scan/   (extension, many links per email)
        "deep": "10/min",      # /api/detect/ (network-heavy)
        "chain": "10/hour",    # /api/chain-report/ (spends the owner's gas)
        "auth": "20/min",      # /api/token/, /api/token/refresh/, /api/signup/ (brute-force guard)
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(hours=12),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
}

# CORS: only the Vite dev site and Chrome extensions. (The extension's service worker is
# exempt from CORS via host_permissions anyway; this keeps random websites out.)
CORS_ALLOWED_ORIGINS = [
    o.strip() for o in os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,null").split(",") if o.strip()
]
CORS_ALLOWED_ORIGIN_REGEXES = [
    r"^chrome-extension://[a-p]{32}$",
    r"^http://(localhost|127\.0\.0\.1)(:\d+)?$",
]

CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

# ─── Blockchain config (set via .env) ─────────────────────────────────────────
BLOCKCHAIN_RPC_URL = os.getenv("BLOCKCHAIN_RPC_URL", "http://127.0.0.1:8545")
CONTRACT_ADDRESS = os.getenv("CONTRACT_ADDRESS", "")
CONTRACT_ABI_PATH = str((BASE_DIR / os.getenv("CONTRACT_ABI_PATH", "../contracts/PhishRegistry.json")).resolve())
OWNER_PRIVATE_KEY = os.getenv("OWNER_PRIVATE_KEY", "")

# A URL may only be written on-chain / marked "confirmed" (-> flagged dangerous for EVERYONE's inbox)
# once this many DIFFERENT users reported it (superusers bypass). Stops one account from poisoning
# the verdicts. Set to 1 for a single-user local demo.
REPORT_CONFIRM_THRESHOLD = int(os.getenv("REPORT_CONFIRM_THRESHOLD", "2"))

# ─── ML model config ──────────────────────────────────────────────────────────
PHISH_MODEL_PATH = os.getenv("PHISH_MODEL_PATH", str(BASE_DIR / "ml" / "models" / "phishing_rf_model.pkl"))
