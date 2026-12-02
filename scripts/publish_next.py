#!/usr/bin/env python3
"""Publish the next queued package.

Moves the first item of queue.json into data.json. Run by
.github/workflows/publish-next.yml on Tuesday, Thursday and Friday (KST 09:00).
Uses only the Python standard library.

Usage:
    python3 scripts/publish_next.py              # publish one item
    python3 scripts/publish_next.py --dry-run    # check only, write nothing
"""
import datetime
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data.json"
QUEUE = ROOT / "queue.json"
KST = datetime.timezone(datetime.timedelta(hours=9))


def fail(message):
    raise SystemExit(f"error: {message}")


def load_queue():
    if not QUEUE.exists():
        return []
    items = json.loads(QUEUE.read_text(encoding="utf-8"))
    if not isinstance(items, list):
        fail("queue.json must be a JSON array")
    return items


def validate(pkg):
    if not isinstance(pkg, dict):
        fail("queue item is not a JSON object")
    title = str(pkg.get("title", "")).strip()
    if not title:
        fail("queue item has no title")
    questions = pkg.get("questions")
    if not isinstance(questions, list) or not questions:
        fail(f"'{title}': questions must be a non-empty list")


def append_to_data(pkg):
    """Append pkg to data.json by editing the text, so the existing layout is kept."""
    text = DATA.read_text(encoding="utf-8")
    existing = json.loads(text)
    if any(entry.get("title") == pkg["title"] for entry in existing):
        fail(f"title already exists in data.json: {pkg['title']}")

    entry = json.dumps(pkg, ensure_ascii=False, indent=4)
    entry = "\n".join("    " + line for line in entry.splitlines())
    head = text[: text.rstrip().rfind("]")].rstrip()
    separator = ",\n" if existing else "\n"
    new_text = head + separator + entry + "\n]\n"

    # Check the result before writing it.
    if len(json.loads(new_text)) != len(existing) + 1:
        fail("data.json check failed after append; nothing was written")
    return new_text


def main():
    dry_run = "--dry-run" in sys.argv
    items = load_queue()
    if not items:
        print("queue.json is empty; nothing to publish")
        return 0

    pkg = items[0]
    validate(pkg)
    pkg.setdefault("date", datetime.datetime.now(KST).date().isoformat())
    new_data = append_to_data(pkg)

    if dry_run:
        print(f"[dry-run] would publish: {pkg['title']} ({pkg['date']})")
        return 0

    DATA.write_text(new_data, encoding="utf-8")
    QUEUE.write_text(
        json.dumps(items[1:], ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"published: {pkg['title']} ({pkg['date']}); left in queue: {len(items) - 1}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
