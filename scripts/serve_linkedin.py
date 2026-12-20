"""Serve the portfolio and its private LinkedIn dashboard on loopback."""

import argparse
import csv
import io
import json
import re
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]
PORTFOLIO_FILES = {
    "index.html", "LinkedIn.html", "astrophotography.html", "styles.css",
    "Kunj.png", "Kunj.pdf", "robots.txt", "sitemap.xml",
}
COACH_FIELDS = ("Conversation", "Timestamp", "User", "Coach")


def split_coach_exchanges(source):
    """LinkedIn exports these transcripts as labelled paragraphs inside a .csv file."""
    markers = list(re.finditer(r"(?m)^(conversation|timestamp|user|coach):[ \t]*", source))
    rows = []
    conversation = ""
    row = {}
    for index, marker in enumerate(markers):
        end = markers[index + 1].start() if index + 1 < len(markers) else len(source)
        field = marker.group(1).title()
        value = source[marker.end():end].strip()
        if field in {"Conversation", "Timestamp"} and row:
            rows.append([row.get(key, "") for key in COACH_FIELDS])
            row = {}
        if field == "Conversation":
            conversation = value
        else:
            row.update({"Conversation": conversation, field: value})
    if row:
        rows.append([row.get(key, "") for key in COACH_FIELDS])
    return list(COACH_FIELDS), rows


def csv_table(path):
    source = path.read_text(encoding="utf-8-sig")
    if path.name == "LearningCoachMessages.csv" and source.startswith("conversation:"):
        return split_coach_exchanges(source)

    records = [row for row in csv.reader(io.StringIO(source, newline="")) if any(row)]
    if path.name == "Connections.csv":
        start = next((i for i, row in enumerate(records) if "Connected On" in row), len(records))
        records = records[start:]
    if not records:
        return [], []

    header, *records = records
    columns = []
    for index, label in enumerate(header):
        label = label.strip() or f"Column {index + 1}"
        name = label
        suffix = 1
        while name in columns:
            suffix += 1
            name = f"{label} ({suffix})"
        columns.append(name)

    rows = []
    width = len(columns)
    for record in records:
        if path.name == "Comments.csv" and rows and len(record) == 1 and not re.match(r"^\d{4}-", record[0]):
            rows[-1][-1] += "\n" + record[0]
            continue
        if len(record) > width:
            record = [*record[:width - 1], ",".join(record[width - 1:])]
        rows.append(record + [""] * (width - len(record)))
    return columns, rows


def read_export(folder):
    datasets = []
    for path in sorted(folder.rglob("*.csv"), key=lambda path: path.as_posix().casefold()):
        columns, rows = csv_table(path)
        datasets.append({"path": path.relative_to(folder).as_posix(), "columns": columns, "rows": rows})
    return {"name": folder.name, "datasets": datasets}


def latest_export():
    choices = []
    for folder in ROOT.glob("Complete_LinkedInDataExport_*"):
        if not folder.is_dir():
            continue
        match = re.search(r"\d{2}-\d{2}-\d{4}", folder.name)
        if match:
            choices.append((datetime.strptime(match[0], "%m-%d-%Y"), folder))
    if not choices:
        raise SystemExit("Place the extracted Complete_LinkedInDataExport folder in the portfolio directory.")
    return max(choices)[1]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def send_head(self):
        if self.headers.get("Host") not in self.server.allowed_hosts:
            self.send_error(403)
            return None

        path = unquote(urlsplit(self.path).path)
        if path == "/api/linkedin-export":
            if self.headers.get("Sec-Fetch-Site") not in {None, "same-origin"}:
                self.send_error(403)
                return None
            try:
                response = json.dumps(read_export(self.server.export), ensure_ascii=False).encode("utf-8")
            except (OSError, UnicodeError, csv.Error):
                self.send_error(500, "The LinkedIn export could not be read")
                return None
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(response)))
            self.end_headers()
            return io.BytesIO(response)

        relative = PurePosixPath(path.lstrip("/") or "index.html")
        if any(part.startswith(".") or "\\" in part or ":" in part for part in relative.parts):
            self.send_error(404)
            return None
        candidate = (ROOT / relative).resolve()
        public_asset = candidate.is_relative_to(ROOT / "assets") and candidate.is_file()
        if relative.as_posix().casefold() == "linkedin.html":
            self.path = "/LinkedIn.html"
        elif relative.as_posix() not in PORTFOLIO_FILES and not public_asset:
            self.send_error(404)
            return None
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=5500)
    parser.add_argument("--export", type=Path, help="Path to an extracted LinkedIn export directory")
    args = parser.parse_args()
    export = args.export.resolve() if args.export else latest_export()
    if not export.is_dir():
        parser.error("--export must point to an extracted directory")

    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.export = export
        port = server.server_port
        server.allowed_hosts = {f"localhost:{port}", f"127.0.0.1:{port}"}
        print(f"Dashboard: http://localhost:{port}/LinkedIn.html", flush=True)
        print(f"Portfolio: http://localhost:{port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
