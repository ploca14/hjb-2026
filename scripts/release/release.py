"""Prepare an RT-CareFlow release or preview the same changelog without writing."""
import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import re
import subprocess
from zoneinfo import ZoneInfo

CALENDAR = re.compile(r"\d{4}\.\d+\.\d+", re.ASCII)
LEGACY = re.compile(r"v1\.\d+\.\d+", re.ASCII)
CATEGORIES = {"Added": "🎉 New", "Fixed": "🐞 Bug fixes", "Changed": "🔧 Changes"}


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def api(path, *, paginate=False):
    options = ["--paginate", "--slurp"] if paginate else []
    return json.loads(subprocess.check_output(["gh", "api", *options, path], text=True))


def latest(tags, pattern):
    return max(
        (tag for tag in tags if pattern.fullmatch(tag)),
        key=lambda tag: tuple(map(int, tag.removeprefix("v").split("."))),
        default=None,
    )


def release_range(mode, branch, tag_head, year):
    tags = git("tag", "--list").splitlines()
    if mode == "hotfix":
        base = branch.removeprefix("hotfix/")
        if branch != f"hotfix/{base}" or not CALENDAR.fullmatch(base) or base not in tags:
            raise ValueError("Run a hotfix from hotfix/<existing calendar tag>.")
        tag_year, minor, micro = map(int, base.split("."))
        version = f"{tag_year}.{minor}.{micro + 1}"
    else:
        newest = latest(tags, CALENDAR)
        tag_year, minor, _ = map(int, newest.split(".")) if newest else (0, 0, 0)
        if tag_year > year:
            raise ValueError(f"The latest version {newest} is ahead of the release year.")
        version = f"{year}.{minor + 1 if tag_year == year else 0}.0"
        reachable = git("tag", "--merged", tag_head).splitlines()
        base = latest(reachable, CALENDAR) or latest(reachable, LEGACY)
        if not base:
            raise ValueError("No previous release tag is reachable.")
    if version in tags:
        raise ValueError(f"Version {version} already exists.")
    subprocess.run(["git", "merge-base", "--is-ancestor", base, tag_head], check=True)
    return base, version


def pull_requests(repo, base, head, branch, preview_pr):
    comparison = api(f"repos/{repo}/compare/{base}...{head}?per_page=100", paginate=True)
    commits = {commit["sha"] for page in comparison for commit in page["commits"]}
    pulls = {}
    for sha in commits:
        for page in api(f"repos/{repo}/commits/{sha}/pulls?per_page=100", paginate=True):
            for pull in page:
                if (pull["merged_at"] and pull["base"]["ref"] == branch
                        and pull["merge_commit_sha"] in commits):
                    pulls[pull["number"]] = pull
    if preview_pr:
        pull = api(f"repos/{repo}/pulls/{preview_pr}")
        if pull["base"]["ref"] == branch:
            pulls[pull["number"]] = pull
    return [pulls[number] for number in sorted(pulls)]


def markdown(text):
    return re.sub(r"([\\`*_\[\]<>])", r"\\\1", " ".join(text.split()))


def render(version, date, pulls):
    sections = {category: [] for category in CATEGORIES}
    authors = {}
    for pull in pulls:
        body = re.sub(r"<!--.*?-->", "", pull["body"] or "", flags=re.S)
        categories = re.findall(r"(?m)^ {0,3}[-*] \[[xX]\] (Added|Fixed|Changed)[ \t\r]*$", body)
        if not categories:
            continue
        if len(categories) > 1:
            raise ValueError(f"PR #{pull['number']} has multiple changelog boxes checked.")
        login = pull["user"]["login"]
        if login not in authors:
            authors[login] = api(f"users/{login}")["name"] or login
        title = markdown(pull["title"])
        author = markdown(authors[login])
        sections[categories[0]].append(f"- [#{pull['number']} {title}]({pull['html_url']}) ({author})")
    entry = [f"## {version} ({date.day}. {date.month}. {date.year})"]
    for category, rows in sections.items():
        if rows:
            count = len(rows)
            entry.append(f"### {CATEGORIES[category]} ({count} change{'s' if count != 1 else ''})\n\n"
                         + "\n".join(rows))
    if len(entry) == 1:
        entry.append("Nothing noteworthy to share with the outside world. 🤷🏻")
    return "\n\n".join(entry) + "\n"


def push_release(version, entry, mode, tag_head, main_head):
    git("switch", "--detach", main_head)
    changelog = Path(f"CHANGELOG-{version.split('.')[0]}.md")
    previous = changelog.read_text() if changelog.exists() else ""
    changelog.write_text(entry + ("\n" + previous if previous else ""), encoding="utf-8")
    git("add", str(changelog))
    if mode == "normal":
        compose = Path("compose.yml")
        updated, count = re.subn(r"(\$\{RTCF_VERSION:-)[^}]+}", rf"\g<1>{version}}}", compose.read_text())
        if count != 1:
            raise ValueError("Expected exactly one RTCF_VERSION default in compose.yml.")
        compose.write_text(updated)
        git("add", str(compose))
    git("config", "user.name", "rtcareflow-release[bot]")
    git("config", "user.email", "rtcareflow-release[bot]@users.noreply.github.com")
    git("commit", "-m", f"docs: add changelog entry for version {version} [skip ci]")
    git("tag", "-a", "--cleanup=verbatim", "-m", entry, version, "HEAD" if mode == "normal" else tag_head)
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        output.write(f"version={version}\n")
    print(git("push", "--atomic", "origin", "HEAD:refs/heads/main", f"refs/tags/{version}"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["normal", "hotfix"])
    parser.add_argument("--branch", required=True)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--preview-pr", type=int)
    args = parser.parse_args()
    if args.mode == "normal" and args.branch != "main":
        parser.error("Run a normal release from main.")
    if args.preview_pr and not args.dry_run:
        parser.error("--preview-pr requires --dry-run.")
    main_head = git("rev-parse", "origin/main")
    tag_head = git("rev-parse", f"origin/{args.branch}") if args.dry_run else git("rev-parse", "HEAD")
    if not args.dry_run and tag_head != git("rev-parse", f"origin/{args.branch}"):
        raise ValueError("The release branch moved since dispatch. Start a new run.")
    now = datetime.now(ZoneInfo("Europe/Prague"))
    base, version = release_range(args.mode, args.branch, tag_head, now.year)
    if not args.dry_run and git("rev-parse", f"{base}^{{commit}}") == tag_head:
        raise ValueError(f"No new commits since {base}.")
    pulls = pull_requests(os.environ["GH_REPO"], base, tag_head, args.branch, args.preview_pr)
    entry = render(version, now, pulls)
    summary = f"Version: `{version}` · Previous tag: `{base}`\n\n{entry}"
    print(summary)
    if path := os.getenv("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as output:
            output.write(summary)
    if not args.dry_run:
        push_release(version, entry, args.mode, tag_head, main_head)


if __name__ == "__main__":
    main()
