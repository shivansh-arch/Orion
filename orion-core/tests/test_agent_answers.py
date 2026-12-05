import unittest
from types import SimpleNamespace

from src.agents.answers import EMPTY_ANSWER
from src.agents.coder import CoderAgent
from src.agents.researcher import ResearcherAgent
from src.client import OrionClient


def reply(content, finish_reason="stop", tool_calls=None):
    message = SimpleNamespace(content=content, tool_calls=tool_calls)
    return SimpleNamespace(choices=[SimpleNamespace(finish_reason=finish_reason, message=message)])


class FakeCompletions:
    """Stands in for the OpenAI SDK: returns the queued replies in order."""

    def __init__(self, *replies):
        self.replies = list(replies)
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        return self.replies.pop(0)


def client_with(*replies):
    client = OrionClient.__new__(OrionClient)
    client.provider = "groq"
    client.model = "test-model"
    completions = FakeCompletions(*replies)
    client.client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    return client, completions


class ChatWithToolsTests(unittest.TestCase):
    def test_reasoning_effort_is_sent_when_given(self):
        client, completions = client_with(reply("hi"))
        client.chat_with_tools([], tools=[], reasoning_effort="low")
        self.assertEqual(completions.calls[0]["extra_body"]["reasoning_effort"], "low")

    def test_reasoning_effort_is_left_out_by_default(self):
        client, completions = client_with(reply("hi"))
        client.chat_with_tools([], tools=[])
        self.assertNotIn("reasoning_effort", completions.calls[0]["extra_body"])

    def test_empty_reply_cut_off_by_the_token_limit_is_retried_once_with_double_budget(self):
        client, completions = client_with(reply("", "length"), reply("the answer"))
        msg = client.chat_with_tools([], tools=[], max_tokens=800)

        self.assertEqual(msg.content, "the answer")
        self.assertEqual([call["max_tokens"] for call in completions.calls], [800, 1600])

    def test_retry_happens_only_once(self):
        client, completions = client_with(reply(None, "length"), reply(None, "length"))
        msg = client.chat_with_tools([], tools=[], max_tokens=800)

        self.assertIsNone(msg.content)
        self.assertEqual(len(completions.calls), 2)

    def test_normal_replies_and_tool_calls_are_not_retried(self):
        for case in (reply("done"), reply(None, "length", tool_calls=["call"]), reply("partial", "length")):
            with self.subTest(case=case):
                client, completions = client_with(case)
                client.chat_with_tools([], tools=[])
                self.assertEqual(len(completions.calls), 1)


class FakeAgentClient:
    def __init__(self, content):
        self.content = content
        self.kwargs = []

    def chat_with_tools(self, messages, tools, **kwargs):
        self.kwargs.append(kwargs)
        return SimpleNamespace(content=self.content, tool_calls=None)


class FakeMemory:
    def __init__(self):
        self.messages = []

    def add(self, role, content, **kwargs):
        self.messages.append({"role": role, "content": content})

    def get_messages(self):
        return list(self.messages)


class AgentFinalAnswerTests(unittest.TestCase):
    AGENTS = (ResearcherAgent, CoderAgent)

    def test_an_empty_final_answer_becomes_a_clear_message(self):
        for agent_class in self.AGENTS:
            for content in ("", None, "   \n"):
                with self.subTest(agent=agent_class.__name__, content=content):
                    result = agent_class(FakeAgentClient(content)).run("q", FakeMemory(), verbose=False)
                    self.assertEqual(result["answer"], EMPTY_ANSWER)

    def test_a_real_answer_is_returned_unchanged(self):
        for agent_class in self.AGENTS:
            with self.subTest(agent=agent_class.__name__):
                result = agent_class(FakeAgentClient("Paris")).run("q", FakeMemory(), verbose=False)
                self.assertEqual(result["answer"], "Paris")

    def test_agents_ask_for_low_reasoning_effort(self):
        for agent_class in self.AGENTS:
            with self.subTest(agent=agent_class.__name__):
                client = FakeAgentClient("ok")
                agent_class(client).run("q", FakeMemory(), verbose=False)
                self.assertEqual(client.kwargs[0]["reasoning_effort"], "low")


if __name__ == "__main__":
    unittest.main()
