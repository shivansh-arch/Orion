"""Read a user's public GitHub history with their own OAuth token."""

import requests

API = "https://api.github.com"
TIMEOUT_SECONDS = 10
PER_PAGE = 100

MAX_REPOS = 100
MAX_COMMITS_PER_REPO = 500
README_CHARS = 3000
# Leave headroom so the user's own GitHub tools keep working.
RATE_LIMIT_FLOOR = 50


class RateLimitLow(Exception):
    """Few GitHub requests left this hour: stop and keep what we have."""


class GitHubAuthError(Exception):
    """The token was revoked or expired."""


class GitHubClient:
    def __init__(self, token, session=None):
        self.session = session or requests.Session()
        self.session.headers.update({
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "OrionAgent/1.0 (learning project)",
        })

    def _get(self, url, params=None, headers=None, allow=()):
        response = self.session.get(url, params=params, headers=headers, timeout=TIMEOUT_SECONDS)

        if response.status_code == 401:
            raise GitHubAuthError("GitHub rejected the token")
        if response.status_code in allow:
            return response
        if response.status_code >= 400:
            raise RuntimeError(f"GitHub request failed with status {response.status_code}")

        remaining = response.headers.get("X-RateLimit-Remaining")
        if remaining is not None and int(remaining) < RATE_LIMIT_FLOOR:
            raise RateLimitLow(f"only {remaining} GitHub requests left")
        return response

    def _paginate(self, url, params, limit, allow=()):
        items = []
        response = self._get(url, params=params, allow=allow)
        while response.status_code < 400:
            items.extend(response.json())
            next_url = response.links.get("next", {}).get("url")
            if len(items) >= limit or not next_url:
                break
            # The next-page URL already carries every query parameter.
            response = self._get(next_url, allow=allow)
        return items[:limit]

    def list_repos(self):
        """The user's own public, non-fork repos, most recently pushed first."""
        raw = self._paginate(
            f"{API}/user/repos",
            {"affiliation": "owner", "visibility": "public", "sort": "pushed", "per_page": PER_PAGE},
            limit=MAX_REPOS * 3,
        )
        repos = [
            {
                "fullName": r["full_name"],
                "name": r["name"],
                "url": r["html_url"],
                "description": r.get("description") or "",
                "stars": r.get("stargazers_count", 0),
                "createdAt": r.get("created_at"),
                "pushedAt": r.get("pushed_at"),
            }
            for r in raw
            if not r.get("fork") and not r.get("private")
        ]
        return repos[:MAX_REPOS]

    def get_languages(self, full_name):
        """Bytes of code per language, e.g. {"Python": 9000}."""
        return self._get(f"{API}/repos/{full_name}/languages").json()

    def get_readme(self, full_name):
        response = self._get(
            f"{API}/repos/{full_name}/readme",
            headers={"Accept": "application/vnd.github.raw+json"},
            allow=(404,),
        )
        if response.status_code == 404:
            return None
        return response.text[:README_CHARS]

    def list_commits(self, full_name, author, since=None):
        params = {"author": author, "per_page": PER_PAGE}
        if since:
            params["since"] = since
        # GitHub answers 409 for a repo with no commits yet.
        raw = self._paginate(f"{API}/repos/{full_name}/commits", params, limit=MAX_COMMITS_PER_REPO, allow=(409,))
        return [
            {"sha": c["sha"], "date": c["commit"]["author"]["date"], "message": c["commit"]["message"]}
            for c in raw
        ]
