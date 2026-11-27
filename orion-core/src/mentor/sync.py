"""Copy a user's public GitHub history into MongoDB.

Python owns github_syncs, github_repos and github_commits. The token is
used for this run only and is never written anywhere.
"""

import logging
from datetime import datetime, timedelta, timezone

from .github_client import GitHubAuthError, GitHubClient, RateLimitLow

log = logging.getLogger(__name__)

STALE_SYNC = timedelta(minutes=30)

MESSAGES = {
    "partial": "GitHub's hourly limit was reached, so only part of your history was synced. Try again later.",
    "revoked": "GitHub access was revoked. Please reconnect.",
    "failed": "Sync failed. Please try again.",
}


def _now():
    return datetime.now(timezone.utc)


def _iso(moment):
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def is_syncing(db, user_id):
    doc = db.github_syncs.find_one({"userId": user_id})
    if not doc or doc.get("status") != "syncing":
        return False
    started = doc["startedAt"]
    if started.tzinfo is None:
        started = started.replace(tzinfo=timezone.utc)
    # A sync that crashed without finishing must not block the user forever.
    return _now() - started < STALE_SYNC


def _forget_repos_not_in(db, user_id, current_names):
    gone = {"userId": user_id, "fullName": {"$nin": list(current_names)}}
    gone_names = [r["fullName"] for r in db.github_repos.find(gone, {"fullName": 1})]
    if gone_names:
        db.github_repos.delete_many({"userId": user_id, "fullName": {"$in": gone_names}})
        db.github_commits.delete_many({"userId": user_id, "repo": {"$in": gone_names}})


def run_sync(db, user_id, token, login, client_factory=GitHubClient, build_profile=None):
    previous = db.github_syncs.find_one({"userId": user_id}) or {}
    # Only a complete sync makes "fetch what's new" safe; after a partial one, read everything again.
    since = previous.get("lastCompleteAt")
    started = _now()

    db.github_syncs.update_one(
        {"userId": user_id},
        {"$set": {"status": "syncing", "startedAt": started, "message": None, "repos": 0, "commits": 0}},
        upsert=True,
    )

    repo_count = commit_count = 0
    status, message = "done", None
    try:
        client = client_factory(token)
        repos = client.list_repos()
        # A repo made private or deleted on GitHub must disappear from Orion too.
        _forget_repos_not_in(db, user_id, [r["fullName"] for r in repos])

        for repo in repos:
            name = repo["fullName"]
            db.github_repos.update_one(
                {"userId": user_id, "fullName": name},
                {"$set": {
                    **repo,
                    "userId": user_id,
                    "languages": client.get_languages(name),
                    "readme": client.get_readme(name),
                    "syncedAt": _now(),
                }},
                upsert=True,
            )
            repo_count += 1

            for commit in client.list_commits(name, author=login, since=since):
                db.github_commits.update_one(
                    {"userId": user_id, "sha": commit["sha"]},
                    {"$set": {**commit, "userId": user_id, "repo": name}},
                    upsert=True,
                )
                commit_count += 1
    except RateLimitLow:
        status, message = "partial", MESSAGES["partial"]
    except GitHubAuthError:
        status, message = "error", MESSAGES["revoked"]
    except Exception as exc:
        # Type only: messages from libraries can echo request details.
        log.error("github sync failed user=%s error=%s", user_id, type(exc).__name__)
        status, message = "error", MESSAGES["failed"]

    update = {
        "status": status,
        "message": message,
        "repos": repo_count,
        "commits": commit_count,
        "finishedAt": _now(),
    }
    if status == "done":
        # The start time, so commits pushed during this sync are picked up next time.
        update["lastCompleteAt"] = _iso(started)
    elif status == "partial":
        update["lastCompleteAt"] = None
    db.github_syncs.update_one({"userId": user_id}, {"$set": update})

    if build_profile and status in ("done", "partial"):
        try:
            build_profile(db, user_id)
        except Exception as exc:
            log.error("profile build failed user=%s error=%s", user_id, type(exc).__name__)

    return db.github_syncs.find_one({"userId": user_id}, {"_id": 0})
