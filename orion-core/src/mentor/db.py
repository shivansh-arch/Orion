import os

from pymongo import MongoClient

_client = None


def get_db():
    """The Orion database shared with the Node backend (default name: orion)."""
    global _client
    if _client is None:
        uri = os.getenv("MONGO_URI")
        if not uri:
            raise RuntimeError("MONGO_URI is missing. Add it to orion-core/.env (same value as the Node backend).")
        _client = MongoClient(uri, tz_aware=True)
    return _client.get_default_database(default="orion")
