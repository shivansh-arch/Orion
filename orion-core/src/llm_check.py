"""Checks that a user's model can do what Orion needs, before their key is saved.

Orion's researcher and coder need tool calls, and the mentor needs JSON
replies. Two tiny calls on the user's own key prove both; a bad key or an
unknown model fails here with the provider's ProviderError.
"""
import json

from src.llm_errors import ProviderError

UNSUITABLE = ProviderError(
    "model_unsuitable",
    "This model can't use tools or JSON replies, which Orion needs. Pick a different model.",
)

PING_TOOL = {
    "type": "function",
    "function": {
        "name": "ping",
        "description": "Answers a connection check.",
        "parameters": {"type": "object", "properties": {}},
    },
}

OK_FORMAT = {
    "type": "json_schema",
    "json_schema": {
        "name": "connection_check",
        "strict": True,
        "schema": {
            "type": "object",
            "properties": {"ok": {"type": "boolean"}},
            "required": ["ok"],
            "additionalProperties": False,
        },
    },
}


def check_model(llm):
    """Raises ProviderError unless the model calls a tool and answers in JSON."""
    message = llm.chat_with_tools(
        messages=[{"role": "user", "content": "This is a connection check. Call the ping tool."}],
        tools=[PING_TOOL],
        temperature=0,
        max_tokens=300,
        reasoning_effort="low",
    )
    if not message.tool_calls:
        raise UNSUITABLE

    reply = llm.chat(
        messages=[{"role": "user", "content": 'This is a connection check. Reply with the JSON {"ok": true}.'}],
        temperature=0,
        max_tokens=300,
        reasoning_effort="low",
        response_format=OK_FORMAT,
    )
    try:
        ok = json.loads(reply).get("ok")
    except (ValueError, AttributeError):
        raise UNSUITABLE from None
    if not isinstance(ok, bool):
        raise UNSUITABLE
