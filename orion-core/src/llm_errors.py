"""Provider failures, worded for the user.

The provider's own error text can echo request details, so it is never
passed on: each failure becomes one fixed message and a code the web client
understands. Not an OpenAIError on purpose: mentor retries catch those, and a
rejected key must not be retried.
"""
import openai


class ProviderError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def provider_error(exc, provider, model):
    """The ProviderError for an exception raised by the openai SDK."""
    from src.client import PROVIDERS

    name = PROVIDERS[provider]["name"]
    if isinstance(exc, (openai.AuthenticationError, openai.PermissionDeniedError)):
        return ProviderError("bad_key", f"Your API key was rejected by {name}.")
    if isinstance(exc, openai.NotFoundError):
        return ProviderError("bad_model", f"{name} doesn't have the model '{model}'.")
    if isinstance(exc, openai.RateLimitError):
        return ProviderError("rate_limited", f"{name} says you've hit your rate limit. Try again later.")
    return ProviderError("provider_error", f"{name} didn't answer. Try again.")
