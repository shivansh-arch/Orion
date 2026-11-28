import os
import unittest
from unittest.mock import patch

import mongomock
from fastapi.testclient import TestClient

from api import server
from src.mentor.db import ensure_indexes

KEY = {"X-Orion-Internal-Key": os.environ["ORION_INTERNAL_KEY"]}
BODY = {"userId": "user-1", "githubToken": "gho_tok", "githubLogin": "alice"}


class MentorSyncEndpointTests(unittest.TestCase):
    def setUp(self):
        self.db = mongomock.MongoClient().db
        ensure_indexes(self.db)
        patcher = patch.object(server, "get_db", return_value=self.db)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = TestClient(server.app)

    def test_requires_the_internal_key(self):
        self.assertEqual(self.client.post("/mentor/sync", json=BODY).status_code, 401)
        bad = self.client.post("/mentor/sync", json=BODY, headers={"X-Orion-Internal-Key": "guess"})
        self.assertEqual(bad.status_code, 401)

    def test_starts_a_background_sync_and_answers_202(self):
        with patch.object(server, "run_sync") as run_sync:
            response = self.client.post("/mentor/sync", json=BODY, headers=KEY)

        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json(), {"status": "syncing"})
        args = run_sync.call_args
        self.assertEqual(args.args[1:4], ("user-1", "gho_tok", "alice"))
        self.assertIn("build_profile", args.kwargs)

    def test_second_request_while_syncing_gets_409(self):
        with patch.object(server, "run_sync"):
            self.client.post("/mentor/sync", json=BODY, headers=KEY)
            second = self.client.post("/mentor/sync", json=BODY, headers=KEY)

        self.assertEqual(second.status_code, 409)
        self.assertEqual(second.json(), {"error": "A sync is already running."})

    def test_rejects_missing_or_empty_fields(self):
        for missing in ("userId", "githubToken", "githubLogin"):
            with self.subTest(missing=missing):
                body = {**BODY, missing: ""}
                self.assertEqual(self.client.post("/mentor/sync", json=body, headers=KEY).status_code, 422)


if __name__ == "__main__":
    unittest.main()
