import os
import unittest
from unittest.mock import patch

import mongomock
from fastapi.testclient import TestClient

from api import server
from src.mentor import sessions
from src.mentor.db import ensure_indexes

KEY = {"X-Orion-Internal-Key": os.environ["ORION_INTERNAL_KEY"]}
LLM = {"provider": "groq", "model": "openai/gpt-oss-20b", "apiKey": "gsk_test_key_1234"}
BODY = {"userId": "user-1", "githubToken": "gho_tok", "githubLogin": "alice", "llm": LLM}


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


SESSION = "a" * 32


class MentorSessionEndpointTests(unittest.TestCase):
    def setUp(self):
        self.db = mongomock.MongoClient().db
        patcher = patch.object(server, "get_db", return_value=self.db)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = TestClient(server.app)

    def post(self, path, body, headers=KEY):
        if isinstance(body, dict) and "userId" in body:
            body = {**body, "llm": LLM}
        return self.client.post(path, json=body, headers=headers)

    def test_every_session_endpoint_requires_the_internal_key(self):
        for path in ("/mentor/sessions", f"/mentor/sessions/{SESSION}/answer", f"/mentor/sessions/{SESSION}/revise"):
            with self.subTest(path=path):
                self.assertEqual(self.post(path, {"userId": "u", "text": "x"}, headers={}).status_code, 401)

    def test_start_passes_the_user_and_returns_the_first_question(self):
        reply = {"sessionId": SESSION, "status": "asking", "question": "What for?"}
        with patch.object(server, "start_session", return_value=reply) as start:
            response = self.post("/mentor/sessions", {"userId": "user-1"})

        self.assertEqual((response.status_code, response.json()), (200, reply))
        self.assertEqual(start.call_args.args[1], "user-1")

    def test_answer_and_revise_pass_session_user_and_text(self):
        for path, name in (("answer", "answer_session"), ("revise", "revise_session")):
            with self.subTest(path=path), patch.object(server, name, return_value={"status": "suggested"}) as call:
                response = self.post(f"/mentor/sessions/{SESSION}/{path}", {"userId": "user-1", "text": "two weekends"})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(call.call_args.args[1:4], (SESSION, "user-1", "two weekends"))

    def test_mentor_errors_map_to_clear_statuses(self):
        cases = [
            (sessions.NotEnoughHistory("Not enough public GitHub history yet."), 409),
            (sessions.SessionNotFound("Session not found."), 404),
            (sessions.SessionStateError("No revisions left."), 409),
            (sessions.MentorUnavailable("Try again."), 503),
            (ValueError("Please write an answer."), 422),
        ]
        for error, status in cases:
            with self.subTest(error=type(error).__name__), patch.object(server, "answer_session", side_effect=error):
                response = self.post(f"/mentor/sessions/{SESSION}/answer", {"userId": "u", "text": "x"})
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.json(), {"error": str(error)})

    def test_every_session_endpoint_requires_llm(self):
        for path in ("/mentor/sessions", f"/mentor/sessions/{SESSION}/answer", f"/mentor/sessions/{SESSION}/revise"):
            with self.subTest(path=path):
                response = self.client.post(path, json={"userId": "u", "text": "x"}, headers=KEY)
                self.assertEqual((response.status_code, response.json()), (422, {"error": "Invalid request."}))

    def test_start_without_history_is_409(self):
        with patch.object(server, "start_session", side_effect=sessions.NotEnoughHistory("Not enough public GitHub history yet.")):
            response = self.post("/mentor/sessions", {"userId": "u"})
        self.assertEqual((response.status_code, response.json()), (409, {"error": "Not enough public GitHub history yet."}))

    def test_bad_text_or_session_id_is_rejected_before_the_mentor_runs(self):
        with patch.object(server, "answer_session") as call:
            for body in ({"userId": "u", "text": ""}, {"userId": "u", "text": "x" * 2001}, {"userId": "u"}):
                with self.subTest(body=str(body)[:40]):
                    self.assertEqual(self.post(f"/mentor/sessions/{SESSION}/answer", body).status_code, 422)
            self.assertEqual(self.post("/mentor/sessions/not-a-session/answer", {"userId": "u", "text": "x"}).status_code, 422)
            call.assert_not_called()


if __name__ == "__main__":
    unittest.main()
