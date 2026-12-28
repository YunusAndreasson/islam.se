#!/usr/bin/env python3
"""Put one approved essay on islam.se.

Runs as root from redaktion-publish.path when the desk has written a request. The desk's
web user can write requests; the user that runs the models cannot. A request is a folder:

    <id>/request.json   {"slug": "...", "update": false}
    <id>/essay.md       the whole file, frontmatter included
    <id>/cover.webp     the picture (may be missing when "update" is true)

The answer is <id>/result.json. Nothing in a request names a path: the slug decides both
paths, and a commit that touches anything else is refused. The text is checked with
master's own checkers, not with code the desk brought along.

    publish.py                 handle every waiting request
    publish.py --self-test     try the refusals
"""

from __future__ import annotations

import fcntl
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

REQUESTS = Path("/opt/redaktion/publish")
CLONE = Path("/opt/redaktion/publish-clone")
KEY = Path("/etc/redaktion/publish-key")
REMOTE = "git@github.com:YunusAndreasson/islam.se.git"
FOLDERS = ("data", "scripts", "apps/web/src/assets/images")
BUILD_UNIT = "islam-se-deploy.service"
LIVE = "https://islam.se"

SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
CATEGORIES = {"Skapelsen", "Koranen", "Själen", "Rättvisa", "Samhälle", "Livsfrågor", "Norden"}
REQUIRED = {"title", "publishedAt", "wordCount", "description", "category"}
ALLOWED = REQUIRED | {"updatedAt", "imageAlt", "imageCaption", "pullquotes", "seoDescription"}
MAX_ESSAY = 200_000
MAX_COVER = 3_000_000


class Refused(Exception):
    """The request can't be published. The text goes to the owner."""


def read_plain(path: Path, limit: int) -> bytes:
    """A regular file of reasonable size. A link could point at anything on the box."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError as error:
        raise Refused(f"{path.name} could not be read: {error.strerror}") from error
    with os.fdopen(fd, "rb") as handle:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode):
            raise Refused(f"{path.name} is not a file.")
        if info.st_size > limit:
            raise Refused(f"{path.name} is too large.")
        return handle.read(limit + 1)


def check_essay(raw: bytes) -> str:
    """Returns the title. Only fields the desk writes, and a body of plain Markdown."""
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as error:
        raise Refused("The essay is not UTF-8.") from error
    match = re.match(r"---\n(.*?)\n---\n(.*)\Z", text, re.S)
    if not match:
        raise Refused("The essay has no frontmatter.")
    fields: dict[str, object] = {}
    for line in match[1].split("\n"):
        name, sep, value = line.partition(": ")
        if not sep or name not in ALLOWED or name in fields:
            raise Refused(f"The frontmatter has a line that doesn't belong there: {line[:60]}")
        try:
            fields[name] = json.loads(value)
        except ValueError as error:
            raise Refused(f"The value of {name} can't be read.") from error
    missing = REQUIRED - fields.keys()
    if missing:
        raise Refused(f"The frontmatter lacks {', '.join(sorted(missing))}.")
    if fields["category"] not in CATEGORIES:
        raise Refused(f"There is no subject called {fields['category']}.")
    title = fields["title"]
    if not isinstance(title, str) or not title.strip() or "\n" in title:
        raise Refused("The title is empty or runs over several lines.")
    # Code spans and fences are shown as text. Everything else is read by the site's
    # Markdown, which passes HTML straight through to the reader.
    body = re.sub(r"```.*?```", "", match[2], flags=re.S)
    body = re.sub(r"`[^`\n]*`", "", body)
    tag = re.search(r"<(?!https?://)[a-zA-Z!/?][^\n]{0,60}", body)
    if tag:
        raise Refused(f"The text contains HTML: {tag[0]}")
    link = re.search(r"\]\s*[(:]\s*<?\s*(?!https?:|/|#|mailto:)[a-zA-Z][a-zA-Z0-9+.-]*:[^\s)]*", body)
    if link:
        raise Refused(f"The text contains a link that isn't a web address: {link[0][:60]}")
    if not body.strip():
        raise Refused("The essay is empty.")
    return title.strip()


def check_cover(raw: bytes) -> None:
    if len(raw) < 1000 or raw[:4] != b"RIFF" or raw[8:12] != b"WEBP":
        raise Refused("The cover is not a WebP picture.")


def check_request(folder: Path) -> dict:
    try:
        request = json.loads(read_plain(folder / "request.json", 10_000))
    except ValueError as error:
        raise Refused("The request can't be read.") from error
    slug = request.get("slug") if isinstance(request, dict) else None
    if not isinstance(slug, str) or len(slug) > 80 or not SLUG.fullmatch(slug):
        raise Refused("The address may only have the letters a to z, digits and hyphens.")
    update = request.get("update") is True
    essay = read_plain(folder / "essay.md", MAX_ESSAY)
    title = check_essay(essay)
    cover = None
    if (folder / "cover.webp").is_symlink() or (folder / "cover.webp").exists():
        cover = read_plain(folder / "cover.webp", MAX_COVER)
        check_cover(cover)
    elif not update:
        raise Refused("The essay has no cover.")
    return {"slug": slug, "update": update, "essay": essay, "cover": cover, "title": title}


def git(*args: str, cwd: Path, check: bool = True) -> str:
    env = {
        "PATH": "/usr/bin:/bin",
        "HOME": "/root",
        "LANG": "C.UTF-8",
        "GIT_SSH_COMMAND": f"ssh -i {KEY} -o IdentitiesOnly=yes -o BatchMode=yes",
        "GIT_AUTHOR_NAME": "Redaktionen",
        "GIT_AUTHOR_EMAIL": "redaktionen@islam.se",
        "GIT_COMMITTER_NAME": "Redaktionen",
        "GIT_COMMITTER_EMAIL": "redaktionen@islam.se",
    }
    run = subprocess.run(["git", *args], cwd=cwd, env=env, capture_output=True, text=True, timeout=600, check=False)
    if check and run.returncode != 0:
        raise Refused(f"git {args[0]} failed: {(run.stderr or run.stdout).strip()[-400:]}")
    return run.stdout


def have_clone() -> None:
    """The script's own clone, made the first time. Only commits; files are fetched as needed."""
    if (CLONE / ".git").is_dir():
        return
    if not KEY.exists():
        raise Refused("The key that may write to GitHub isn't on the server yet, so nothing can be published.")
    CLONE.mkdir(mode=0o700, exist_ok=True)
    git("clone", "--quiet", "--filter=blob:none", "--no-checkout", REMOTE, str(CLONE), cwd=CLONE.parent)


def add_tree(tree: Path) -> None:
    """A clean copy of master, with the folders the checkers and the essay need."""
    git("worktree", "add", "--quiet", "--detach", "--no-checkout", str(tree), "origin/master", cwd=CLONE)
    git("sparse-checkout", "set", *FOLDERS, cwd=tree)
    git("checkout", "--quiet", "--detach", "origin/master", cwd=tree)


def place(tree: Path, request: dict) -> set[str]:
    """Write the two files, and return the only paths the commit may touch."""
    slug = request["slug"]
    article = f"data/articles/{slug}.md"
    cover = f"apps/web/src/assets/images/{slug}.webp"
    exists = (tree / article).exists()
    if exists and not request["update"]:
        raise Refused(f"islam.se already has an essay at /{slug}/. Change the title, or the address.")
    if request["update"] and not exists:
        raise Refused(f"There is no essay at /{slug}/ to correct.")
    allowed = {article}
    (tree / article).write_bytes(request["essay"])
    if request["cover"] is not None:
        (tree / cover).write_bytes(request["cover"])
        allowed.add(cover)
    return allowed


def run_checks(tree: Path, slug: str) -> None:
    """Master's own checkers, on the file as it will stand."""
    article = f"data/articles/{slug}.md"
    for script, args, what in (
        ("check-quran-quotes.py", [], "A Quran quotation is not in Bernström's wording"),
        ("check-house-style.py", ["--severity", "error"], "House style"),
        ("check-chart-sources.py", ["--offline"], "A figure lacks its source"),
    ):
        run = subprocess.run(
            ["python3", f"scripts/{script}", *args, article],
            cwd=tree, capture_output=True, text=True, timeout=180, check=False,
        )
        if run.returncode != 0:
            raise Refused(f"{what}:\n{(run.stdout + run.stderr).strip()[-800:]}")


def commit_and_push(request: dict) -> str:
    slug = request["slug"]
    have_clone()
    for attempt in (1, 2):
        git("fetch", "--quiet", "origin", "master", cwd=CLONE)
        with tempfile.TemporaryDirectory(prefix="redaktion-publish-") as temp:
            tree = Path(temp) / "tree"
            add_tree(tree)
            try:
                allowed = place(tree, request)
                run_checks(tree, slug)
                git("add", "--", *sorted(allowed), cwd=tree)
                staged = set(git("diff", "--cached", "--name-only", cwd=tree).split("\n")) - {""}
                if not staged:
                    raise Refused("islam.se already has exactly this text.")
                if not staged <= allowed:
                    raise Refused(f"The commit would touch other files: {', '.join(sorted(staged - allowed))}")
                verb = "Correct" if request["update"] else "Publish"
                git("commit", "--quiet", "-m", f"{verb} »{request['title']}«", cwd=tree)
                sha = git("rev-parse", "HEAD", cwd=tree).strip()
                try:
                    git("push", "--quiet", "origin", "HEAD:master", cwd=tree)
                    return sha
                except Refused:
                    # Somebody pushed between the fetch and the push. Start again from the new master.
                    if attempt == 2:
                        raise
            finally:
                git("worktree", "remove", "--force", str(tree), cwd=CLONE, check=False)
    raise Refused("master kept moving. Try again.")


def build() -> None:
    """Start the site's own build with its own guards, and wait for the outcome."""
    # A build that is already running has pulled master without this essay.
    for _ in range(90):
        active = subprocess.run(["systemctl", "is-active", BUILD_UNIT], capture_output=True, text=True, check=False)
        if active.stdout.strip() not in ("activating", "active", "deactivating"):
            break
        time.sleep(20)
    since = str(int(time.time()))
    run = subprocess.run(["systemctl", "start", BUILD_UNIT], capture_output=True, text=True, check=False)
    log = subprocess.run(
        ["journalctl", "-u", BUILD_UNIT, "--since", f"@{since}", "-o", "cat", "--no-pager"],
        capture_output=True, text=True, check=False,
    ).stdout
    if run.returncode == 0 and "another run holds the lock" not in log:
        return
    reasons = [line for line in log.split("\n") if "refusing" in line or "another run holds" in line]
    raise Refused(
        "The essay is on master, but the site was not rebuilt. It goes live with the next build. "
        + " ".join(reasons or log.strip().split("\n")[-4:])[:700]
    )


def is_live(slug: str) -> bool:
    # Cloudflare answers Python's own user agent with 403.
    page = urllib.request.Request(f"{LIVE}/{slug}/", headers={"User-Agent": "islam-se-publish"})
    for _ in range(18):
        try:
            with urllib.request.urlopen(page, timeout=20) as answer:
                if answer.status == 200:
                    return True
        except (urllib.error.URLError, TimeoutError):
            pass
        time.sleep(10)
    return False


def answer(folder: Path, status: str, message: str, commit: str = "") -> None:
    """Written beside and moved into place. The folder belongs to the web user, so a planted
    link must not decide where root writes."""
    fd, temp = tempfile.mkstemp(dir=REQUESTS.parent, prefix=".result-")
    with os.fdopen(fd, "w") as handle:
        json.dump({"status": status, "message": message, "commit": commit, "at": int(time.time())}, handle)
    os.chmod(temp, 0o644)
    os.replace(temp, folder / "result.json")


def handle(folder: Path) -> None:
    pushed = ""
    try:
        request = check_request(folder)
        # Taken: the request is moved aside first, so a crash can't publish it twice.
        os.replace(folder / "request.json", folder / "taken.json")
        answer(folder, "requested", "Checking the text against master.")
        pushed = commit_and_push(request)
        answer(folder, "pushed", "On master. The site is being rebuilt.", pushed)
        build()
        if is_live(request["slug"]):
            answer(folder, "live", f"https://islam.se/{request['slug']}/", pushed)
        else:
            answer(folder, "pushed", "The site was rebuilt, but the page doesn't answer yet.", pushed)
    except Refused as error:
        answer(folder, "pushed" if pushed else "failed", str(error), pushed)
    except Exception as error:  # the owner is waiting for some answer
        answer(folder, "pushed" if pushed else "failed", f"The publish script stopped: {error}", pushed)
        raise
    finally:
        if (folder / "request.json").exists():
            os.replace(folder / "request.json", folder / "taken.json")


def main() -> int:
    with open("/run/redaktion-publish.lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for folder in sorted(REQUESTS.iterdir(), key=lambda p: p.name):
            if folder.is_symlink() or not folder.is_dir() or not re.fullmatch(r"\d{1,9}", folder.name):
                continue
            if (folder / "request.json").exists():
                handle(folder)
    return 0


def self_test() -> int:
    good = (
        '---\ntitle: "En titel"\npublishedAt: "2026-12-24T08:00:00.000Z"\nwordCount: 3\n'
        'description: "Ingress."\ncategory: "Rättvisa"\n---\nEtt stycke med <https://a.se> och [länk](/x/).\n'
    )
    webp = b"RIFF" + b"\0" * 4 + b"WEBP" + b"\0" * 2000
    failures: list[str] = []

    def attempt(name: str, wanted: str | None, slug: object = "en-titel", essay: str = good,
                cover: bytes | None = webp, update: bool = False, prepare=None) -> None:
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp) / "1"
            folder.mkdir()
            (folder / "request.json").write_text(json.dumps({"slug": slug, "update": update}))
            (folder / "essay.md").write_text(essay)
            if cover is not None:
                (folder / "cover.webp").write_bytes(cover)
            tree = Path(temp) / "tree"
            (tree / "data/articles").mkdir(parents=True)
            (tree / "apps/web/src/assets/images").mkdir(parents=True)
            (tree / "data/articles/finns.md").write_text("x")
            if prepare:
                prepare(folder)
            try:
                paths = place(tree, check_request(folder))
                got = None
                if any(".." in p or not p.startswith(("data/articles/", "apps/web/src/assets/images/")) for p in paths):
                    got = "wrote outside"
            except Refused as error:
                got = str(error)
        if (wanted is None) != (got is None) or (wanted and wanted not in (got or "")):
            failures.append(f"{name}: wanted {wanted!r}, got {got!r}")

    def swap_for_link(name: str):
        def prepare(folder: Path) -> None:
            (folder / name).unlink()
            (folder / name).symlink_to("/etc/hostname")
        return prepare

    attempt("a good essay", None)
    for slug in ("../../etc/passwd", "a/b", "A", "", "a--b", "a.md", "a\n", None, "x" * 81):
        attempt(f"slug {slug!r}", "address", slug=slug)
    attempt("script", "HTML", essay=good + "<script>x</script>")
    attempt("tag over two lines", "HTML", essay=good + "<img\nsrc=x>")
    attempt("comment", "HTML", essay=good + "<!-- x -->")
    attempt("script link", "web address", essay=good + "[a](javascript:alert(1))")
    attempt("script reference link", "web address", essay=good + "[a]: javascript:alert(1)")
    attempt("tag in a code span", None, essay=good + "Skriv `<b>`.")
    attempt("less than", None, essay=good + "2 < 3 och 5 > 4.")
    attempt("unknown field", "doesn't belong", essay=good.replace("wordCount: 3", 'wordCount: 3\nlayout: "x"'))
    attempt("no subject", "category", essay=good.replace('category: "Rättvisa"\n', ""))
    attempt("wrong subject", "no subject", essay=good.replace("Rättvisa", "Annat"))
    attempt("no frontmatter", "frontmatter", essay="Bara text.")
    attempt("no cover", "no cover", cover=None)
    attempt("cover that is something else", "WebP", cover=b"GIF89a" + b"\0" * 2000)
    attempt("linked essay", "could not be read", prepare=swap_for_link("essay.md"))
    attempt("linked cover", "could not be read", prepare=swap_for_link("cover.webp"))
    attempt("linked request", "could not be read", prepare=swap_for_link("request.json"))
    attempt("taken address", "already has an essay", slug="finns")
    attempt("correction", None, slug="finns", update=True, cover=None)
    attempt("correction of nothing", "no essay at", slug="finns-inte", update=True, cover=None)
    for failure in failures:
        print(f"  ✗ {failure}")
    print("publish.py: the refusals hold" if not failures else f"publish.py: {len(failures)} faults")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(self_test() if "--self-test" in sys.argv[1:] else main())
