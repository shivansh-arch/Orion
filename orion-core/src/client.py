from dotenv import load_dotenv
import os
from openai import APIConnectionError, APIError, OpenAI

from src.llm_errors import provider_error

# Every provider Orion can call. Fixed addresses only: users pick a provider,
# never a URL, so nobody can point Orion's server somewhere else.
PROVIDERS = {
    "groq": {"name": "Groq", "base_url": "https://api.groq.com/openai/v1"},
    "openai": {"name": "OpenAI", "base_url": "https://api.openai.com/v1"},
    "openrouter": {"name": "OpenRouter", "base_url": "https://openrouter.ai/api/v1"},
}

# The model the local CLI uses with the owner's own Groq key.
DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"


class OrionClient:
    """One user's AI provider, model and key, for the length of one request."""

    def __init__(self, provider, model, api_key):
        if provider not in PROVIDERS:
            raise ValueError("Unknown AI provider.")

        self.provider = provider
        self.model = model
        self.client = OpenAI(api_key=api_key, base_url=PROVIDERS[provider]["base_url"])

    @classmethod
    def from_env(cls):
        """The owner's Groq key from .env: for the local CLI only, never the API server."""
        load_dotenv()

        api_key = os.getenv("GROQ_API_KEY") or os.getenv("YOUR_GROQ_API_KEY")

        if not api_key:
            raise ValueError(
                "GROQ_API_KEY is not configured. Add it to .env before running Orion."
            )

        return cls("groq", DEFAULT_GROQ_MODEL, api_key)

    def _extra(self, reasoning_effort):
        # Groq-only settings: other providers reject unknown fields.
        if self.provider != "groq":
            return {}
        extra_body = {"include_reasoning": False}
        if reasoning_effort is not None:
            extra_body["reasoning_effort"] = reasoning_effort
        return {"extra_body": extra_body}

    def _create(self, **kwargs):
        try:
            return self.client.chat.completions.create(model=self.model, **kwargs)
        except (APIError, APIConnectionError) as exc:
            # from None: the SDK error can carry request details.
            raise provider_error(exc, self.provider, self.model) from None

    def chat(self, messages, temperature=0.7, max_tokens=1000, reasoning_effort=None, response_format=None):
        options = {}
        if response_format is not None:
            options["response_format"] = response_format

        response = self._create(
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            **self._extra(reasoning_effort),
            **options,
        )

        content = response.choices[0].message.content
        if content is None:
            content = ""

        return content

    def chat_with_tools(self, messages, tools, temperature=0.7, max_tokens=1000, reasoning_effort=None):
        def ask(budget):
            return self._create(
                messages=messages,
                tools=tools,
                temperature=temperature,
                max_tokens=budget,
                **self._extra(reasoning_effort),
            ).choices[0]

        choice = ask(max_tokens)
        # Hidden reasoning counts against max_tokens: when it uses the whole
        # budget the model stops before writing anything. Try once with double.
        if choice.finish_reason == "length" and not choice.message.tool_calls and not choice.message.content:
            choice = ask(max_tokens * 2)

        return choice.message
