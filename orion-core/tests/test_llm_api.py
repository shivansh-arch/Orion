import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import mongomock
from fastapi.testclient import TestClient

from api import server
from src.llm_errors import ProviderError

KEY = {"X-Orion-Internal-Key": os.environ["ORION_INTERNAL_KEY"]}
SECRET = "sk-secret-123456"


def llm(api_key=SECRET, provider="groq", model="openai/gpt-oss-20b"):
    return {"provider": provider, "model": model, "apiKey": api_key}


class FakeClient:
    """Stands in for OrionClient; records how each request built it."""

    built = []
    calls_tool = True
    json_reply = '{"ok": true}'

    def __init__(self, provider, model, api_key):
        self.args = (provider, model, api_key)
        FakeClient.built.append(self.args)

    def chat_with_tools(self, messages, tools, **kwargs):
        tool_calls = [SimpleNamespace(function=SimpleNamespace(name="ping", arguments="{}"))] if self.calls_tool else None
        return SimpleNamespace(content=None if self.calls_tool else "I won't call tools.", tool_calls=tool_calls)

    def chat(self, messages, **kwargs):
        return self.json_reply


class FakeOrchestrator:
    def __init__(self, client):
        self.client = client

    def route(self, query):
        return "chat"

    def get_system_prompt(self, route):
        return "system"

    def run_route(self, route, query, memory):
        return f"answered with key {self.client.args[2][-4:]}"


class LlmApiTests(unittest.TestCase):
    def setUp(self):
        FakeClient.built = []
        FakeClient.calls_tool = True
        FakeClient.json_reply = '{"ok": true}'
        for name, value in (
            ("OrionClient", FakeClient),
            ("Orchestrator", FakeOrchestrator),
            ("build_memory", lambda **kwargs: []),
            ("get_db", lambda: mongomock.MongoClient().db),
        ):
            patcher = patch.object(server, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.client = TestClient(server.app)

    def run_agent(self, body):
        return self.client.post("/agent/run", json=body, headers=KEY)

    def test_agent_run_requires_llm(self):
        response = self.run_agent({"query": "hi"})
        self.assertEqual((response.status_code, response.json()), (422, {"error": "Invalid request."}))

    def test_validation_errors_never_echo_the_api_key(self):
        for bad in (llm(provider="evil"), llm(model="has space"), {**llm(), "apiKey": SECRET + " x"}):
            with self.subTest(bad=bad["provider"] + bad["model"]):
                response = self.run_agent({"query": "hi", "llm": bad})
                self.assertEqual(response.status_code, 422)
                self.assertNotIn(SECRET, response.text)
        self.assertEqual(FakeClient.built, [])

    def test_each_request_builds_its_own_client_from_its_own_llm(self):
        first = self.run_agent({"query": "hi", "llm": llm("gsk_user_A_key_1111")})
        second = self.run_agent({"query": "hi", "llm": llm("sk-or-user_B_key_2222", provider="openrouter", model="x/y")})

        self.assertEqual(first.json(), {"response": "answered with key 1111"})
        self.assertEqual(second.json(), {"response": "answered with key 2222"})
        self.assertEqual(FakeClient.built, [
            ("groq", "openai/gpt-oss-20b", "gsk_user_A_key_1111"),
            ("openrouter", "x/y", "sk-or-user_B_key_2222"),
        ])

    def test_provider_error_becomes_424_with_code(self):
        error = ProviderError("bad_key", "Your API key was rejected by Groq.")
        with patch.object(FakeOrchestrator, "run_route", side_effect=error):
            response = self.run_agent({"query": "hi", "llm": llm()})
        self.assertEqual(response.status_code, 424)
        self.assertEqual(response.json(), {"error": "Your API key was rejected by Groq.", "code": "bad_key"})

    def test_mentor_step_with_a_rejected_key_answers_424_bad_key(self):
        error = ProviderError("bad_key", "Your API key was rejected by Groq.")
        with patch.object(server, "start_session", side_effect=error):
            response = self.client.post("/mentor/sessions", json={"userId": "u", "llm": llm()}, headers=KEY)
        self.assertEqual(response.status_code, 424)
        self.assertEqual(response.json()["code"], "bad_key")

    def test_llm_check_passes_for_a_model_that_calls_the_tool_and_returns_json(self):
        response = self.client.post("/llm/check", json={"llm": llm()}, headers=KEY)
        self.assertEqual((response.status_code, response.json()), (200, {"ok": True}))
        self.assertEqual(FakeClient.built, [("groq", "openai/gpt-oss-20b", SECRET)])

    def test_llm_check_rejects_a_model_that_ignores_the_tool(self):
        FakeClient.calls_tool = False
        response = self.client.post("/llm/check", json={"llm": llm()}, headers=KEY)
        self.assertEqual(response.status_code, 424)
        self.assertEqual(response.json(), {
            "error": "This model can't use tools or JSON replies, which Orion needs. Pick a different model.",
            "code": "model_unsuitable",
        })

    def test_llm_check_rejects_a_model_without_json_replies(self):
        for reply in ("sure, ok!", '{"fine": true}', '{"ok": "yes"}'):
            with self.subTest(reply=reply):
                FakeClient.json_reply = reply
                response = self.client.post("/llm/check", json={"llm": llm()}, headers=KEY)
                self.assertEqual((response.status_code, response.json()["code"]), (424, "model_unsuitable"))

    def test_llm_check_requires_the_internal_key(self):
        response = self.client.post("/llm/check", json={"llm": llm()})
        self.assertEqual(response.status_code, 401)
        self.assertEqual(FakeClient.built, [])


if __name__ == "__main__":
    unittest.main()
