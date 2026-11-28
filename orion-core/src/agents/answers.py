EMPTY_ANSWER = "I couldn't finish that answer. Please try again, or ask a narrower question."


def final_answer(content):
    """The agent's reply, or a clear message when the model returned nothing."""
    if content and content.strip():
        return content
    return EMPTY_ANSWER
