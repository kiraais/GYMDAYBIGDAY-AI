"""Prepare reviewed JSON/CSV entries or a metadata-backed Markdown/PDF document."""
import argparse
import csv
import json
from pathlib import Path


def prepare(path, metadata):
    suffix = path.suffix.lower()
    if suffix == ".json":
        entries = json.loads(path.read_text(encoding="utf-8-sig"))
    elif suffix == ".csv":
        with path.open(encoding="utf-8-sig", newline="") as source:
            entries = list(csv.DictReader(source))
            for entry in entries:
                entry["source"] = json.loads(entry.get("source") or "{}")
    elif suffix in (".md", ".pdf"):
        if not metadata:
            raise ValueError("Markdown and PDF require a JSON metadata sidecar")
        entry = json.loads(metadata.read_text(encoding="utf-8"))
        if suffix == ".pdf":
            from pypdf import PdfReader

            entry["answer"] = "\n".join(page.extract_text() or "" for page in PdfReader(path).pages)
        else:
            entry["answer"] = path.read_text(encoding="utf-8-sig")
        entries = [entry]
    else:
        raise ValueError("Use JSON, CSV, Markdown, or PDF")
    if not isinstance(entries, list) or any(not isinstance(entry, dict) for entry in entries):
        raise ValueError("Expected an array of entries")
    return [entry for entry in entries if entry.get("approval") == "approved"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("--metadata", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(prepare(args.path, args.metadata), ensure_ascii=True))
    except (OSError, ValueError, TypeError, ImportError) as error:
        parser.exit(1, f"Knowledge import failed: {error}\n")


if __name__ == "__main__":
    main()
