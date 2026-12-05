import unittest
from types import SimpleNamespace

import httpx
import openai

from src.client import PROVIDERS, OrionClient
from src.llm_errors import ProviderError

KEY = "sk-secret-123456"
REQUEST = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")


def ok_reply():
    message = SimpleNamespace(content="hi", tool_calls=None)
    return SimpleNamespace(choices=[SimpleNamespace(finish_reason="stop", message=message)])


class FakeCompletions:
    def __init__(self, result):
        self.result = result
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


def client_for(provider, result, model="m1"):
    client = OrionClient(provider, model, KEY)
    completions = FakeCompletions(result)
    client.client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    return client, completions


def status_error(cls, status):
    # The provider's own text can echo request details: it must never reach the user.
    return cls(f"provider says no to {KEY}", response=httpx.Response(status, request=REQUEST), body=None)


class ProviderTableTests(unittest.TestCase):
    def test_each_provider_uses_its_fixed_base_url(self):
        expected = {
            "groq": "https://api.groq.com/openai/v1",
            "openai": "https://api.openai.com/v1",
            "openrouter": "https://openrouter.ai/api/v1",
        }
        self.assertEqual(set(PROVIDERS), set(expected))
        for provider, url in expected.items():
            with self.subTest(provider=provider):
                client = OrionClient(provider, "m", KEY)
                self.assertTrue(str(client.client.base_url).startswith(url))
                self.assertEqual((client.provider, client.model), (provider, "m"))

    def test_unknown_provider_is_refused(self):
        with self.assertRaises(ValueError):
            OrionClient("evil", "m", KEY)


class ExtraBodyTests(unittest.TestCase):
    def test_groq_gets_reasoning_extra_body_and_others_do_not(self):
        client, completions = client_for("groq", ok_reply())
        client.chat_with_tools([], tools=[], reasoning_effort="low")
        client.chat([], reasoning_effort="low")
        for call in completions.calls:
            self.assertEqual(call["extra_body"]["reasoning_effort"], "low")

        for provider in ("openai", "openrouter"):
            with self.subTest(provider=provider):
                client, completions = client_for(provider, ok_reply())
                client.chat_with_tools([], tools=[], reasoning_effort="low")
                client.chat([], reasoning_effort="low")
                for call in completions.calls:
                    self.assertNotIn("extra_body", call)
                    self.assertNotIn("reasoning_effort", call)


class ProviderErrorTests(unittest.TestCase):
    CASES = (
        (status_error(openai.AuthenticationError, 401), "bad_key", "Your API key was rejected by Groq."),
        (status_error(openai.PermissionDeniedError, 403), "bad_key", "Your API key was rejected by Groq."),
        (status_error(openai.NotFoundError, 404), "bad_model", "Groq doesn't have the model 'm1'."),
        (status_error(openai.RateLimitError, 429), "rate_limited", "Groq says you've hit your rate limit. Try again later."),
        (status_error(openai.InternalServerError, 500), "provider_error", "Groq didn't answer. Try again."),
        (openai.APIConnectionError(request=REQUEST), "provider_error", "Groq didn't answer. Try again."),
    )

    def test_provider_errors_are_mapped(self):
        for exc, code, message in self.CASES:
            for call in ("chat", "chat_with_tools"):
                with self.subTest(error=type(exc).__name__, call=call):
                    client, _ = client_for("groq", exc)
                    with self.assertRaises(ProviderError) as caught:
                        if call == "chat":
                            client.chat([])
                        else:
                            client.chat_with_tools([], tools=[])
                    self.assertEqual((caught.exception.code, caught.exception.message), (code, message))

    def test_provider_error_message_never_contains_the_key(self):
        for exc, _, _ in self.CASES:
            with self.subTest(error=type(exc).__name__):
                client, _ = client_for("groq", exc)
                with self.assertRaises(ProviderError) as caught:
                    client.chat([])
                self.assertNotIn(KEY, str(caught.exception))
                self.assertNotIn(KEY, caught.exception.message)
                self.assertIsNone(caught.exception.__cause__)

    def test_provider_error_is_not_an_openai_error(self):
        # Mentor retries catch OpenAIError; a rejected key must not be retried.
        self.assertFalse(issubclass(ProviderError, openai.OpenAIError))


if __name__ == "__main__":
    unittest.main()
