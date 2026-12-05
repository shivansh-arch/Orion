from src.client import OrionClient
from src.agents.orchestrator import Orchestrator
from src.memory import build_memory
from src.planner import Planner
from rich.console import Console
from rich.markdown import Markdown
from rich.panel import Panel

from src.voice import listen, speak

console = Console()


def print_result(result):
    answer = (result.get("answer") or "").strip() or "*(empty answer)*"
    tools = ", ".join(result.get("tools_used") or []) or "none"
    console.print(Panel(Markdown(answer), title="Orion", border_style="cyan"))
    console.print(f"[dim]tools: {tools} | iterations: {result.get('iterations', '?')}[/dim]\n")


def main():
    client = OrionClient.from_env()
    orchestrator = Orchestrator(client, enable_content_routes=True)
    planner = Planner(client)

    voice_mode = False

    print("Orion Agent")
    print("Commands: quit | voice on | voice off | plan: ...")

    while True:
        if voice_mode:
            query = listen()
            if query is None:
                continue
        else:
            query = input("You: ").strip()

        if not query:
            continue

        command = query.lower()

        if command == "quit":
            if voice_mode:
                speak("Goodbye!")
            else:
                print("Goodbye!")
            break

        elif command == "voice on":
            voice_mode = True
            speak("Voice mode enabled.")
            continue

        elif command == "voice off":
            voice_mode = False
            print("Voice mode disabled.")
            continue

        elif command.startswith("plan:"):
            task_query = query[5:].strip()

            result = planner.run(
                task_query,
                orchestrator,
            )

            output = []

            for i, (task, res) in enumerate(
                zip(result["tasks"], result["results"]),
                start=1,
            ):
                print(f"\nTask {i}: {task}")
                print_result(res)

                output.append(str(res.get("answer", res)))

            if voice_mode:
                speak(". ".join(output))

        else:
            # Decide which agent should answer
            route = orchestrator.route(query)
            print(f"[debug] classified route: {route}")

            # Get the correct system prompt for that agent
            system_prompt = orchestrator.get_system_prompt(route)

            # Build request-scoped memory
            memory = build_memory(
                client=client,
                system_prompt=system_prompt,
            )

            # Execute using the selected agent
            result = orchestrator.run_route(
                route=route,
                query=query,
                memory=memory,
            )

            # Content routes print their own user-friendly output in
            # content_agent.cli, so do not print their raw return values.
            if route in {"show_activity", "make_post"}:
                continue

            print_result(result)

            if voice_mode:
                speak(result.get("answer", ""))


if __name__ == "__main__":
    main()
