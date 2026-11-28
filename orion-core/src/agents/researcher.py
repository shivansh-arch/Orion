import json

from src.agents.answers import final_answer
from src.tools.search import search
from src.tools.web import fetch_webpage


class ResearcherAgent:
    def __init__(self, client):
        self.client = client

        self.tools_schemas = [
            {
                "type": "function",
                "function": {
                    "name": "search",
                    "description": "Search for information on the web using Exa and Wikipedia.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "query": {
                                "type": "string",
                                "description": "The search query."
                            }
                        },
                        "required": ["query"]
                    }
                }
            },
            {
                "type": "function",
                "function": {
                    "name": "fetch_webpage",
                    "description": "Fetch a webpage and return its clean text content.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "url": {
                                "type": "string",
                                "description": "The webpage URL."
                            }
                        },
                        "required": ["url"]
                    }
                }
            }
        ]

        self.tools_functions = {
            "search": search,
            "fetch_webpage": fetch_webpage
        }

    def run(self, query, memory, max_iterations=10, verbose=True):

        

        memory.add("user", query)

        activity = ["Started research"]
        tools_used = []

        for i in range(max_iterations):

            if verbose:
                print(f"\nIteration {i + 1}/{max_iterations}")

            activity.append(f"Iteration {i + 1}")

            msg = self.client.chat_with_tools(
                messages=memory.get_messages(),
                tools=self.tools_schemas,
                temperature=0,
                max_tokens=800,
                reasoning_effort="low",
            )

            # ----------------------------
            # Final Answer
            # ----------------------------
            if not msg.tool_calls:

                answer = final_answer(msg.content)

                if verbose:
                    print(f"Assistant: {answer}")

                memory.add("assistant", answer)

                activity.append("Generated final answer" if answer is msg.content else "No answer generated")

                return {
                    "answer": answer,
                    "iterations": i + 1,
                    "activity": activity,
                    "tools_used": tools_used,
                }

            # ----------------------------
            # Save assistant tool call
            # ----------------------------
            if hasattr(msg, "model_dump"):
                dumped = msg.model_dump(exclude_none=True)
            else:
                dumped = {
                    "role": "assistant",
                    "content": msg.content,
                    "tool_calls": msg.tool_calls,
                }

            memory.add(
                "assistant",
                dumped.get("content"),
                tool_calls=dumped.get("tool_calls")
            )

            # ----------------------------
            # Execute tool calls
            # ----------------------------
            for tc in msg.tool_calls:

                fn_name = tc.function.name
                fn_args = json.loads(tc.function.arguments or "{}")

                tools_used.append(fn_name)
                activity.append(f"Called {fn_name}")

                if verbose:
                    print(f"Tool call: {fn_name}")
                    print(f"Arguments: {fn_args}")

                if fn_name in self.tools_functions:

                    try:
                        result = self.tools_functions[fn_name](**fn_args)

                    except Exception as e:
                        result = json.dumps({"error": str(e)})
                        activity.append(f"{fn_name} failed")

                else:
                    result = json.dumps(
                        {"error": f"Unknown tool '{fn_name}'"}
                    )
                    activity.append(f"Unknown tool: {fn_name}")

                if verbose:
                    print(f"Tool result:\n{result}")

                memory.add(
                    "tool",
                    str(result),
                    tool_call_id=tc.id,
                    name=fn_name
                )

        activity.append("Maximum iterations reached")

        return {
            "answer": "Max iterations reached without a final answer.",
            "iterations": max_iterations,
            "activity": activity,
            "tools_used": tools_used,
        }