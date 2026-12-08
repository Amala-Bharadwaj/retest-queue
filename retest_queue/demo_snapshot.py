"""Write the Apache DeltaSpike snapshot that the Forge app replays in demo mode."""

import argparse
import json
import urllib.request
from pathlib import Path

import pandas as pd

from retest_queue.features import WORK_DONE

SEARCH = "https://issues.apache.org/jira/rest/api/2/search?jql=project={}&fields=summary&maxResults=500&startAt={}"


def summaries(project):
    out, start = {}, 0
    while True:
        req = urllib.request.Request(SEARCH.format(project, start), headers={"User-Agent": "retest-queue"})
        page = json.load(urllib.request.urlopen(req, timeout=60))
        out.update({i["key"]: i["fields"]["summary"] for i in page["issues"]})
        start += len(page["issues"])
        if not page["issues"] or start >= page["total"]:
            return out


def list_time(closes, min_closes):
    """Latest Monday 00:00 UTC whose previous 7 days hold at least `min_closes` work-done closes."""
    done = closes[closes.resolution.str.strip().str.lower().isin(WORK_DONE)]
    closed = pd.to_datetime(done.closed, unit="ms", utc=True)
    mondays = closed.dt.normalize() + pd.to_timedelta(7 - closed.dt.dayofweek, unit="D")
    for end in sorted(mondays.unique(), reverse=True):
        if ((closed > end - pd.Timedelta(days=7)) & (closed <= end)).sum() >= min_closes:
            return end


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--parity", default="data/feature_parity.json")
    parser.add_argument("--project", default="DELTASPIKE")
    parser.add_argument("--min-closes", type=int, default=10)
    parser.add_argument("--at", help="list time as an ISO date; defaults to the latest week with --min-closes closes")
    parser.add_argument("--out", default="forge/src/demo/deltaspike.json")
    args = parser.parse_args()

    data = json.loads(Path(args.parity).read_text())
    names = summaries(args.project)
    issues = []
    for issue in data["issues"]:
        if not any(i["field"] == "resolution" for h in issue["changelog"]["histories"] for i in h["items"]):
            continue
        issue["fields"]["summary"] = names.get(issue["key"], issue["fields"]["summary"])
        issues.append(issue)
    now = pd.Timestamp(args.at, tz="UTC") if args.at else list_time(pd.DataFrame(data["closes"]), args.min_closes)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps({
        "project": args.project,
        "source": "Public Jira Dataset (Montgomery, Lüders and Maalej, MSR 2022)",
        "now": now.isoformat(),
        "issues": issues,
    }, separators=(",", ":")))
    print(f"{len(issues)} issues, list made at {now}")


if __name__ == "__main__":
    main()
