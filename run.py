"""Optional Python launcher for the Node.js bot."""

import os
from pathlib import Path
import subprocess

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent


def main() -> int:
    load_dotenv(ROOT / ".env", interpolate=False)
    token = os.getenv("DISCORD_TOKEN", "").strip()
    if not token or token == "your_key_here":
        raise SystemExit("Заполните DISCORD_TOKEN в .env")
    os.environ["DISCORD_TOKEN"] = token
    try:
        return subprocess.run(["node", "index.js"], cwd=ROOT, check=False).returncode
    except FileNotFoundError:
        raise SystemExit("Установите Node.js 24 или новее.") from None


if __name__ == "__main__":
    raise SystemExit(main())
