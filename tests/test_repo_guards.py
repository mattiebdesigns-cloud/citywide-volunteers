"""Public-repo safety checks (PROJECT.md sections 3 and 13; CLAUDE.md "Never commit here").

- No private folder, source list or .env file in this repo, now or in its history.
- No file names the private repo, a private folder path or a local path (Q278).
- No key-shaped text in tracked files or in the history.
- The checkers themselves catch what they should (self-tests with invented keys).
"""

from __future__ import annotations

from pathlib import Path

import pytest

from guards import repo_guard

ROOT = Path(__file__).resolve().parent.parent


def test_no_private_files_in_public_repo():
    problems = repo_guard.find_leaks(ROOT)
    assert not problems, "\n".join(problems)


def test_no_secrets_in_files_or_history():
    findings = repo_guard.find_secrets(ROOT, history=True)
    assert not findings, "\n".join(str(f) for f in findings)


@pytest.mark.parametrize(
    "path",
    [
        "config/site.yml",
        "supabase/migrations/001.sql",
        "support/kb/faq.md",
        "outreach/drafts/a.md",
        "web/src/pages/index.astro",
        "docs/sources/some-source.md",
        ".env",
        "site/.env.local",
        "pvscrapers/sources.yml",
        "anything/campaign-sources.yml",
        "tests/fixtures/campaign/page.html",
        "site/site.yml",
        # Not on the allow list: private-repo files and folders.
        ".claude/agents/x.md",
        "IDEAS.md",
        "docs/OWNER-SETUP.md",
        "docs/market/x.md",
        "docs/RESEARCH-SCHEDULE.md",
        "pipeline/x.py",
        "schema/x.json",
        "data/x.json",
        "docs/sub/x.schema.json",
        "notes.txt",
    ],
)
def test_leak_check_flags_private_paths(path: str):
    assert repo_guard.forbidden_reason(path)


@pytest.mark.parametrize(
    "path",
    [
        "pvscrapers/platforms/example.py",
        "site/src/config/filters.ts",
        "site/src/i18n/en.json",
        "docs/EVENT-FORMAT.md",
        "docs/design.md",
        "docs/event.schema.json",
        "docs/examples/events.sample.json",
        "tests/fixtures/example/page.html",
        ".github/workflows/ci.yml",
        "README.md",
        "LICENSE",
        "CONTRIBUTING.md",
        "CLAUDE.md",
        "pyproject.toml",
        "uv.lock",
        ".gitignore",
    ],
)
def test_leak_check_allows_public_paths(path: str):
    assert repo_guard.forbidden_reason(path) is None


# Invented key-shaped strings, assembled at run time so this file itself
# never contains anything that looks like a key.
FAKE = "Ab3dE5gH7jK9mN1pQ2rS4tU6vW8xY0zA"


@pytest.mark.parametrize(
    "line",
    [
        "-----BEGIN " + "RSA PRIVATE KEY-----",
        "AKIA" + "ABCDEFGHIJKLMNOP",
        "token: gh" + "p_" + FAKE + "1234",
        "ANTHROPIC_API_KEY=sk-" + "ant-" + FAKE,
        "RESEND_API_KEY=re" + "_Ab3dE5gH_" + FAKE,
        "eyJ" + "hbGciOiJIUzI1NiJ9.eyJ" + "yb2xlIjoic2VydmljZSJ9." + FAKE,
        "SUPABASE_SERVICE_ROLE_KEY=" + FAKE,
        'password = "' + FAKE + '"',
        "DATABASE_URL=postgresql://postgres:"
        + "Tr0ub4dor-"
        + "horse@db.invented.supabase.co:5432/db",
        "git clone https://bot:" + FAKE[:12] + "@github.com/owner/repo",
        "REDIS_URL=redis://:" + FAKE[:14] + "@cache.invented.org:6379",
    ],
)
def test_secret_scan_catches_invented_keys(line: str):
    assert repo_guard.scan_text(line), "scanner missed an invented key"


@pytest.mark.parametrize(
    "line",
    [
        "ANTHROPIC_API_KEY=",
        "RESEND_API_KEY=${{ secrets.RESEND_API_KEY }}",
        "key = os.environ.get('ANTHROPIC_API_KEY')",
        "SUPABASE_ANON_KEY=your-anon-key-here-1234",
        'hash = "sha256:' + "0" * 64 + '"',
        "Respect robots.txt and each site's terms.",
        "postgresql://user:pw@x.supabase.com",
        "https://user:token@github.com/owner/repo",
        "postgresql://user:password@localhost:5432/db",
        "https://x-access-token:${{ secrets.TOKEN }}@github.com/owner/repo",
        "postgres://app:${DB_PASSWORD}@localhost/db",
        "https://example.org/events?a=b:c@d",
        "mailto:someone@example.org",
    ],
)
def test_secret_scan_ignores_ordinary_lines(line: str):
    assert not repo_guard.scan_text(line)


def test_secret_scan_never_reports_the_value(tmp_path):
    secret = "Tr0ub4dor-" + "horse"
    (tmp_path / "settings.txt").write_text("DB=postgresql://app:" + secret + "@db.invented.org/x\n")
    import subprocess

    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    findings = repo_guard.find_secrets(tmp_path, history=False)
    assert findings, "scanner missed the invented password"
    assert all(secret not in str(f) for f in findings)


def test_secret_scan_reads_commit_messages(tmp_path):
    import subprocess

    key = "sk-" + "ant-" + FAKE
    git = ["git", "-C", str(tmp_path), "-c", "user.name=Test", "-c", "user.email=test@example.org"]
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / "notes.txt").write_text("nothing secret here\n")
    subprocess.run([*git, "add", "notes.txt"], check=True)
    subprocess.run([*git, "commit", "-q", "-m", "Add notes\n\nused key " + key], check=True)
    findings = [str(f) for f in repo_guard.find_secrets(tmp_path, history=True)]
    assert any(f.startswith("commit ") and " message: " in f for f in findings), findings
    assert all(key not in f and FAKE not in f for f in findings)


def test_secret_scan_reads_tag_messages(tmp_path):
    import subprocess

    key = "sk-" + "ant-" + FAKE
    git = ["git", "-C", str(tmp_path), "-c", "user.name=Test", "-c", "user.email=test@example.org"]
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / "notes.txt").write_text("nothing secret here\n")
    subprocess.run([*git, "add", "notes.txt"], check=True)
    subprocess.run([*git, "commit", "-q", "-m", "Add notes"], check=True)
    subprocess.run([*git, "tag", "-a", "v0.0.1", "-m", "Release\n\nkey " + key], check=True)
    findings = [str(f) for f in repo_guard.find_secrets(tmp_path, history=True)]
    assert any(f.startswith("tag v0.0.1 message: ") for f in findings), findings
    assert all(key not in f and FAKE not in f for f in findings)


def _new_repo(tmp_path, with_commit=True):
    import subprocess

    git = ["git", "-C", str(tmp_path), "-c", "user.name=Test", "-c", "user.email=test@example.org"]
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    if with_commit:
        (tmp_path / "notes.txt").write_text("nothing secret here\n")
        subprocess.run([*git, "add", "notes.txt"], check=True)
        subprocess.run([*git, "commit", "-q", "-m", "Add notes"], check=True)
    return git


def test_empty_repo_scans_clean(tmp_path):
    _new_repo(tmp_path, with_commit=False)
    assert repo_guard.find_secrets(tmp_path, history=True) == []


def test_git_failure_fails_the_scan(tmp_path, monkeypatch):
    _new_repo(tmp_path)
    real = repo_guard._git_bytes

    def broken(repo, *args):
        if args[0] == "log":
            return real(repo, "log", "--no-such-option")
        return real(repo, *args)

    monkeypatch.setattr(repo_guard, "_git_bytes", broken)
    with pytest.raises(repo_guard.GitError):
        repo_guard.find_secrets(tmp_path, history=True)


def test_not_a_repo_fails_the_scan(tmp_path):
    with pytest.raises(Exception):  # noqa: B017 (any failure is right; passing clean is wrong)
        repo_guard.find_secrets(tmp_path, history=True)


def test_secret_scan_follows_nested_tags(tmp_path):
    import subprocess

    key = "sk-" + "ant-" + FAKE
    git = _new_repo(tmp_path)
    subprocess.run([*git, "tag", "-a", "inner", "-m", "key " + key], check=True)
    subprocess.run(
        [*git, "tag", "-a", "outer", "-m", "Outer tag", "inner"], check=True, capture_output=True
    )
    subprocess.run([*git, "tag", "-d", "inner"], check=True, capture_output=True)
    findings = [str(f) for f in repo_guard.find_secrets(tmp_path, history=True)]
    assert any(f.startswith("tag outer (inner tag ") for f in findings), findings
    assert all(FAKE not in f for f in findings)


def test_secret_scan_reads_tagged_file_and_folder(tmp_path):
    import subprocess

    key = "sk-" + "ant-" + FAKE
    git = _new_repo(tmp_path)
    blob = subprocess.run(
        [*git, "hash-object", "-w", "--stdin"],
        input="KEY=" + key + "\n",
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    tree = subprocess.run(
        [*git, "mktree"],
        input=f"100644 blob {blob}\tsecret.env\n",
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    subprocess.run([*git, "tag", "just-a-file", blob], check=True)
    subprocess.run([*git, "tag", "just-a-folder", tree], check=True)
    findings = [str(f) for f in repo_guard.find_secrets(tmp_path, history=True)]
    assert any(f.startswith("tag just-a-file file ") for f in findings), findings
    assert any(f.startswith("tag just-a-folder folder file secret.env") for f in findings), findings
    assert all(FAKE not in f for f in findings)


def test_secret_scan_reads_merge_commits(tmp_path):
    import subprocess

    key = "sk-" + "ant-" + FAKE
    git = _new_repo(tmp_path)

    def run(*args):
        subprocess.run([*git, *args], check=True, capture_output=True)

    base = subprocess.run(
        [*git, "rev-parse", "--abbrev-ref", "HEAD"], check=True, capture_output=True, text=True
    ).stdout.strip()
    run("checkout", "-q", "-b", "side")
    (tmp_path / "side.txt").write_text("side branch work\n")
    run("add", "side.txt")
    run("commit", "-q", "-m", "Side work")
    run("checkout", "-q", base)
    (tmp_path / "main.txt").write_text("main branch work\n")
    run("add", "main.txt")
    run("commit", "-q", "-m", "Main work")
    # Merge, and slip a key into the merge commit itself.
    run("merge", "--no-commit", "--no-ff", "side")
    (tmp_path / "config.txt").write_text("KEY=" + key + "\n")
    run("add", "config.txt")
    run("commit", "-q", "-m", "Merge side")
    # Remove it in the next commit, so only the history still has it.
    (tmp_path / "config.txt").write_text("KEY=\n")
    run("add", "config.txt")
    run("commit", "-q", "-m", "Remove key")
    findings = [str(f) for f in repo_guard.find_secrets(tmp_path, history=True)]
    assert len(findings) == 1, findings
    assert findings[0].startswith("commit ") and "config.txt" in findings[0]
    assert FAKE not in findings[0]


def test_secret_scan_skips_ignored_files_but_not_committed_ones(tmp_path):
    import subprocess

    key = "sk-" + "ant-" + FAKE
    git = _new_repo(tmp_path)
    (tmp_path / ".gitignore").write_text("node_modules/\n")
    (tmp_path / "node_modules").mkdir()
    (tmp_path / "node_modules" / "package.js").write_text("key = '" + key + "'\n")
    assert repo_guard.find_secrets(tmp_path, history=False) == []
    # A file forced into git despite the ignore rule is still scanned.
    (tmp_path / "node_modules" / "forced.js").write_text("key = '" + key + "'\n")
    subprocess.run([*git, "add", "-f", "node_modules/forced.js"], check=True)
    findings = [str(f) for f in repo_guard.find_secrets(tmp_path, history=False)]
    assert findings == ["node_modules/forced.js:1: possible Anthropic API key"], findings


def _copy_case(tmp_path, private_path: str):
    """A public repo with one committed drawing file, and a private repo that
    holds a byte-for-byte copy of it at `private_path`. Invented content."""
    import subprocess

    public = tmp_path / "public"
    private = tmp_path / "private"
    public.mkdir()
    private.mkdir()
    git = _new_repo(public)
    source = public / "site/src/components/ui/causeArt.ts"
    source.parent.mkdir(parents=True)
    source.write_text("// MIT\nexport const invented = 'drawing one';\n")
    subprocess.run([*git, "add", "site"], check=True)
    subprocess.run([*git, "commit", "-q", "-m", "Add drawing"], check=True)
    subprocess.run(["git", "init", "-q", str(private)], check=True)
    copy = private / private_path
    copy.parent.mkdir(parents=True)
    copy.write_bytes(source.read_bytes())
    return public, private, git, source


def _content_findings(public, private):
    """Only the content comparison (the helper repo's notes.txt is off the allow list)."""
    return [p for p in repo_guard.find_leaks(public, private) if p.startswith("private file ")]


def test_leak_check_allows_listed_unchanged_copy_of_public_file(tmp_path):
    public, private, _, _ = _copy_case(tmp_path, "web/src/lib/art/causeArt.ts")
    assert _content_findings(public, private) == []


def test_leak_check_flags_unlisted_copy_of_public_file(tmp_path):
    public, private, _, _ = _copy_case(tmp_path, "web/src/lib/art/otherArt.ts")
    problems = _content_findings(public, private)
    assert problems == [
        "private file web/src/lib/art/otherArt.ts has an exact copy in the public repo or its history"
    ]


def test_leak_check_flags_listed_copy_once_public_source_changes(tmp_path):
    # The copy now matches only an older public version: no longer a current
    # copy of its source, so it is compared like any private file.
    import subprocess

    public, private, git, source = _copy_case(tmp_path, "web/src/lib/art/causeArt.ts")
    source.write_text("// MIT\nexport const invented = 'drawing two';\n")
    subprocess.run([*git, "commit", "-q", "-am", "Change drawing"], check=True)
    problems = _content_findings(public, private)
    assert problems == [
        "private file web/src/lib/art/causeArt.ts has an exact copy in the public repo or its history"
    ]


# ---------------------------------------------------------------------------
# Words inside the public repo's files (owner, Q278; checklist Q143).
# Local paths and the invented repo name are assembled at run time, so this
# file never contains them itself.

HOME = "/" + "Users"
NAME = "invented-" + "hidden-place"


@pytest.mark.parametrize(
    "line",
    [
        "// built from " + HOME + "/someone/code/thing/data",
        "cd " + "~" + "/code/thing",
        "cp out.json " + "/tm" + "p/build/out.json",
        "file:///" + "tm" + "p/x.html",
        "see " + "/ho" + "me/someone/thing",
        "C:\\" + "Users\\someone\\thing",
        "cache in " + "/private/va" + "r/folders/ab/xyz",
        "key in " + "~" + "/.ssh/id_x",
    ],
)
def test_text_check_catches_local_paths(line: str):
    assert repo_guard.scan_private_words(line, "site/src/x.ts") == [
        (1, "a path on someone's computer")
    ]


@pytest.mark.parametrize(
    "line",
    [
        "// Field names from supabase/functions/x/index.ts.",
        "// Field names and limits from support/contact-worker/README.md.",
        "See web/src/lib/x.ts for the rules.",
        "the totals file (metrics/listings-ledger.json, version 4)",
        "outreach/drafts/a.md",
        "`config/` holds it",
        "see docs/sources/a-source.md",
        "see docs/decisions/0066-x.md",
        "fixtures in tests/fixtures/campaign/page.html",
        'return root / "config/sources.yml"',
    ],
)
def test_text_check_catches_private_folder_paths(line: str):
    hits = repo_guard.scan_private_words(line, "site/src/x.ts")
    assert len(hits) == 1 and hits[0][1].startswith("private folder path "), hits


@pytest.mark.parametrize(
    "line",
    [
        "git clone https://github.com/someone/" + NAME + ".git",
        "next to " + NAME.replace("-", "_") + " on disk",
        "# " + NAME.upper() + " holds it",
    ],
)
def test_text_check_catches_private_repo_name(line: str):
    hits = repo_guard.scan_private_words(line, "site/src/x.ts", {NAME})
    assert hits == [(1, "names the private repo")]
    assert all(NAME not in what for _, what in hits)


@pytest.mark.parametrize(
    "text",
    [
        # Labelled as private, on the same line or the line before or after.
        "/** The id pattern (web/README.md, private): ids that match. */",
        "// the private repo's metrics/listings-ledger.json",
        "// web/README.md contract in\n// the private repo). Built only when set.",
        (
            "The exception applies only in the private repo: it needs PROJECT.md and\n"
            "config/sources.yml at the repo root."
        ),
        "// (support/contact-worker README, private).",
        # The settings file every city has (Q252).
        "// a city chooses its drawing in config/site.yml",
        # A folder inside another path, a web address or a package name.
        "site/src/config/filters.ts",
        "pvscrapers/support/x.py",
        "https://example.org/support/help and https://example.org/web/x",
        'import { createClient } from "@supabase/supabase-js";',
        "../web/x.ts",
        # Words, not paths.
        "Supabase holds accounts; config files are private; support us.",
        "Say /users/ in a web address path: https://example.org/users/1",
        "Write temp files to ${{ runner.temp }}/build.",
        # The name rule matches whole words only.
        "citywide-volunteers and " + NAME + "s-extra and pre-" + NAME,
    ],
)
def test_text_check_allows_approved_and_ordinary_text(text: str):
    assert repo_guard.scan_private_words(text, "site/src/x.ts", {NAME}) == []


def test_text_check_needs_the_label_near_the_path():
    text = "This file is private.\n\n\n// from supabase/functions/x."
    assert repo_guard.scan_private_words(text, "site/src/x.ts") == [
        (4, "private folder path supabase/")
    ]


def test_text_check_folder_rule_skips_only_the_guard_files():
    line = "supabase/migrations/001.sql"
    assert repo_guard.scan_private_words(line, "tests/test_repo_guards.py") == []
    assert repo_guard.scan_private_words(line, "tests/guards/repo_guard.py") == []
    assert repo_guard.scan_private_words(line, "tests/test_other.py")
    # The local-path and name rules still apply to the guard files.
    local = HOME + "/someone/x"
    assert repo_guard.scan_private_words(local, "tests/test_repo_guards.py")
    assert repo_guard.scan_private_words(NAME, "tests/guards/repo_guard.py", {NAME})


def test_guard_file_does_not_flag_itself():
    path = ROOT / "tests/guards/repo_guard.py"
    text = path.read_text(encoding="utf-8")
    assert repo_guard.scan_private_words(text, "tests/guards/repo_guard.py") == []


def test_private_repo_names_come_from_folder_and_origin(tmp_path):
    import subprocess

    private = tmp_path / NAME
    private.mkdir()
    subprocess.run(["git", "init", "-q", str(private)], check=True)
    assert repo_guard.private_repo_names(private) == {NAME}
    subprocess.run(
        ["git", "-C", str(private), "remote", "add", "origin", "git@example.org:o/other-name.git"],
        check=True,
    )
    assert repo_guard.private_repo_names(private) == {NAME, "other-name"}


def test_leak_check_reads_file_text_and_never_prints_the_name(tmp_path):
    import subprocess

    public = tmp_path / "public"
    private = tmp_path / NAME
    public.mkdir()
    private.mkdir()
    git = _new_repo(public)
    subprocess.run(["git", "init", "-q", str(private)], check=True)
    page = public / "site/src/page.ts"
    page.parent.mkdir(parents=True)
    page.write_text(
        "// ok line\n"
        "// see ../" + NAME + "/data\n"
        "// from support/contact-worker/README.md\n"
        "// built in " + HOME + "/someone/x\n"
    )
    subprocess.run([*git, "add", "site"], check=True)
    subprocess.run([*git, "commit", "-q", "-m", "Add page"], check=True)
    problems = [p for p in repo_guard.find_leaks(public, private) if "(in the file's text)" in p]
    assert problems == [
        "site/src/page.ts:2: names the private repo (in the file's text)",
        "site/src/page.ts:3: private folder path support/ (in the file's text)",
        "site/src/page.ts:4: a path on someone's computer (in the file's text)",
    ]
    # Without the private repo, the name is unknown; the other rules still run.
    without = [p for p in repo_guard.find_leaks(public) if "(in the file's text)" in p]
    assert without == problems[1:]
    # An untracked new file is read too (it could be committed next).
    (public / "site/src/new.ts").write_text("// " + "~" + "/code/x\n")
    assert any(p.startswith("site/src/new.ts:1:") for p in repo_guard.find_leaks(public))
