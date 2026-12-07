# catchPhish — AI + Web3 phishing detector, now with a real-time Gmail extension

**Start here: [`catchphish-web3-final/INTEGRATION_GUIDE.md`](INTEGRATION_GUIDE.md)**

## Quick start (Gmail extension only — 1 terminal)
```bash
cd catchphish-web3-final/backend
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                  # Windows: copy .env.example .env
python manage.py migrate        # migrations ship with the repo
python manage.py runserver 8000
```
Then Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → `catchphish-web3-final/extension`, open Gmail.

| Layer | Folder | Needed for Gmail extension? |
|---|---|---|
| Extension (MV3, plain JS) | `catchphish-web3-final/extension` | yes |
| Django API + fast scanner | `catchphish-web3-final/backend` | yes |
| ML model (deep scan) | `catchphish-web3-final/colab` | optional |
| Hardhat contract | `catchphish-web3-final/contracts` | optional |
| React dashboard | `catchphish-web3-final/frontend` | optional |

Reusable LLM prompt for rebuilding/extending this: [`catchphish-web3-final/LLM_PROMPT.md`](LLM_PROMPT.md)
