from dotenv import load_dotenv
import os
from openai import OpenAI


class OrionClient:
    def __init__(self):
        load_dotenv()

        api_key = os.getenv("GROQ_API_KEY") or os.getenv("YOUR_GROQ_API_KEY")

        if not api_key:
            raise ValueError(
                "GROQ_API_KEY is not configured. Add it to .env before running Orion."
            )

        self.client = OpenAI(
            api_key=api_key,
            base_url="https://api.groq.com/openai/v1",
        )

        self.model = "openai/gpt-oss-20b"

    def chat(self, messages, temperature=0.7, max_tokens=1000, reasoning_effort=None, response_format=None):
        extra_body = {"include_reasoning": False}
        if reasoning_effort is not None:
            extra_body["reasoning_effort"] = reasoning_effort

        options = {}
        if response_format is not None:
            options["response_format"] = response_format

        response = self.client.chat.completions.create(
            model=self.model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            extra_body=extra_body,
            **options,
        )

        content = response.choices[0].message.content
        if content is None:
            content = ""

        return content

    def chat_with_tools(self, messages, tools, temperature=0.7, max_tokens=1000, reasoning_effort=None):
        extra_body = {"include_reasoning": False}
        if reasoning_effort is not None:
            extra_body["reasoning_effort"] = reasoning_effort

        def ask(budget):
            return self.client.chat.completions.create(
                model=self.model,
                messages=messages,
                tools=tools,
                temperature=temperature,
                max_tokens=budget,
                extra_body=extra_body,
            ).choices[0]

        choice = ask(max_tokens)
        # Hidden reasoning counts against max_tokens: when it uses the whole
        # budget the model stops before writing anything. Try once with double.
        if choice.finish_reason == "length" and not choice.message.tool_calls and not choice.message.content:
            choice = ask(max_tokens * 2)

        return choice.message
