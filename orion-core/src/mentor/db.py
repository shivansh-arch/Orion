import os

from pymongo import ASCENDING, MongoClient

_client = None


def ensure_indexes(db):
    """Unique keys make re-syncs upsert instead of duplicating, and make claim_sync race-safe."""
    db.github_syncs.create_index([("userId", ASCENDING)], unique=True)
    db.github_repos.create_index([("userId", ASCENDING), ("fullName", ASCENDING)], unique=True)
    db.github_commits.create_index([("userId", ASCENDING), ("sha", ASCENDING)], unique=True)
    db.github_commits.create_index([("userId", ASCENDING), ("repo", ASCENDING), ("date", ASCENDING)])
    db.developer_profiles.create_index([("userId", ASCENDING)], unique=True)
    db.mentor_sessions.create_index([("userId", ASCENDING)])


def get_db():
    """The Orion database shared with the Node backend (default name: orion)."""
    global _client
    if _client is None:
        uri = os.getenv("MONGO_URI")
        if not uri:
            raise RuntimeError("MONGO_URI is missing. Add it to orion-core/.env (same value as the Node backend).")
        _client = MongoClient(uri, tz_aware=True)
    return _client.get_default_database(default="orion")
