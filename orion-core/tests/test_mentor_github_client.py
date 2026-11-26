import unittest

from src.mentor.github_client import (
    MAX_COMMITS_PER_REPO,
    MAX_REPOS,
    GitHubAuthError,
    GitHubClient,
    RateLimitLow,
)

API = "https://api.github.com"


class FakeResponse:
    def __init__(self, status=200, body=None, text="", remaining=4000, next_url=None):
        self.status_code = status
        self._body = body
        self.text = text
        self.headers = {"X-RateLimit-Remaining": str(remaining)}
        self.links = {"next": {"url": next_url}} if next_url else {}

    def json(self):
        return self._body


class FakeSession:
    """Answers by URL path; records every request."""

    def __init__(self, routes):
        self.routes = routes
        self.calls = []
        self.headers = {}

    def get(self, url, params=None, headers=None, timeout=None):
        self.calls.append({"url": url, "params": params or {}, "headers": {**self.headers, **(headers or {})}, "timeout": timeout})
        route = self.routes[url]
        return route(params or {}) if callable(route) else route


def repo(name, fork=False, private=False):
    return {
        "full_name": f"alice/{name}",
        "name": name,
        "html_url": f"https://github.com/alice/{name}",
        "description": f"{name} description",
        "stargazers_count": 3,
        "created_at": "2025-01-01T00:00:00Z",
        "pushed_at": "2026-11-01T00:00:00Z",
        "fork": fork,
        "private": private,
    }


def commit(i):
    return {"sha": f"sha{i}", "commit": {"message": f"Commit {i}\n\nBody {i}", "author": {"date": f"2026-11-{(i % 28) + 1:02d}T10:00:00Z"}}}


class RepoTests(unittest.TestCase):
    def test_follows_pagination_and_drops_forks_and_private_repos(self):
        page2 = f"{API}/user/repos?page=2"
        session = FakeSession({
            f"{API}/user/repos": FakeResponse(body=[repo("orion"), repo("forked", fork=True)], next_url=page2),
            page2: FakeResponse(body=[repo("secret", private=True), repo("notes")]),
        })

        repos = GitHubClient("tok", session=session).list_repos()

        self.assertEqual([r["fullName"] for r in repos], ["alice/orion", "alice/notes"])
        self.assertEqual(repos[0]["url"], "https://github.com/alice/orion")
        self.assertEqual(session.calls[0]["params"]["affiliation"], "owner")

    def test_caps_the_number_of_repos(self):
        session = FakeSession({f"{API}/user/repos": FakeResponse(body=[repo(f"r{i}") for i in range(MAX_REPOS + 20)])})
        self.assertEqual(len(GitHubClient("tok", session=session).list_repos()), MAX_REPOS)

    def test_every_request_sends_the_token_a_user_agent_and_a_timeout(self):
        session = FakeSession({f"{API}/user/repos": FakeResponse(body=[])})
        GitHubClient("tok-123", session=session).list_repos()
        call = session.calls[0]
        self.assertEqual(call["headers"]["Authorization"], "Bearer tok-123")
        self.assertIn("User-Agent", call["headers"])
        self.assertEqual(call["timeout"], 10)


class RepoDetailTests(unittest.TestCase):
    def test_languages(self):
        session = FakeSession({f"{API}/repos/alice/orion/languages": FakeResponse(body={"Python": 900, "JavaScript": 100})})
        self.assertEqual(GitHubClient("tok", session=session).get_languages("alice/orion"), {"Python": 900, "JavaScript": 100})

    def test_readme_is_truncated_and_missing_readme_is_none(self):
        session = FakeSession({
            f"{API}/repos/alice/orion/readme": FakeResponse(text="x" * 5000),
            f"{API}/repos/alice/empty/readme": FakeResponse(status=404),
        })
        client = GitHubClient("tok", session=session)
        self.assertEqual(len(client.get_readme("alice/orion")), 3000)
        self.assertIsNone(client.get_readme("alice/empty"))

    def test_commits_are_simplified_filtered_by_author_and_since(self):
        session = FakeSession({f"{API}/repos/alice/orion/commits": FakeResponse(body=[commit(1)])})
        commits = GitHubClient("tok", session=session).list_commits("alice/orion", author="alice", since="2026-11-01T00:00:00Z")

        self.assertEqual(commits, [{"sha": "sha1", "date": "2026-11-02T10:00:00Z", "message": "Commit 1\n\nBody 1"}])
        self.assertEqual(session.calls[0]["params"]["author"], "alice")
        self.assertEqual(session.calls[0]["params"]["since"], "2026-11-01T00:00:00Z")

    def test_empty_repo_returns_no_commits(self):
        session = FakeSession({f"{API}/repos/alice/empty/commits": FakeResponse(status=409)})
        self.assertEqual(GitHubClient("tok", session=session).list_commits("alice/empty", author="alice"), [])

    def test_commits_are_capped_across_pages(self):
        pages = {}
        for p in range(1, 8):
            url = f"{API}/repos/alice/big/commits" if p == 1 else f"{API}/repos/alice/big/commits?page={p}"
            nxt = f"{API}/repos/alice/big/commits?page={p + 1}"
            pages[url] = FakeResponse(body=[commit(i) for i in range(100 * p, 100 * p + 100)], next_url=nxt)
        commits = GitHubClient("tok", session=FakeSession(pages)).list_commits("alice/big", author="alice")
        self.assertEqual(len(commits), MAX_COMMITS_PER_REPO)


class FailureTests(unittest.TestCase):
    def test_low_rate_limit_stops_the_client(self):
        session = FakeSession({f"{API}/user/repos": FakeResponse(body=[], remaining=10)})
        with self.assertRaises(RateLimitLow):
            GitHubClient("tok", session=session).list_repos()

    def test_revoked_token_raises_auth_error(self):
        session = FakeSession({f"{API}/user/repos": FakeResponse(status=401)})
        with self.assertRaises(GitHubAuthError):
            GitHubClient("tok", session=session).list_repos()

    def test_other_http_errors_raise(self):
        session = FakeSession({f"{API}/repos/alice/orion/languages": FakeResponse(status=500)})
        with self.assertRaises(RuntimeError):
            GitHubClient("tok", session=session).get_languages("alice/orion")


if __name__ == "__main__":
    unittest.main()
