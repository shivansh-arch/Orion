export const NO_ANSWER_TEXT = "Orion couldn't produce an answer this time. Please try again.";

// The text to show for a /chat response: never raw JSON.
export function pickAnswer(data) {
  const responseObj = data.response || data;
  const answer = typeof responseObj === 'string'
    ? responseObj
    : responseObj.answer || responseObj.response;
  return typeof answer === 'string' && answer.trim() ? answer : NO_ANSWER_TEXT;
}

// The text chat shows when a reply is an error. The "AI is off" notice is
// guidance, not a failure, so it is shown without the "Error:" prefix.
export function chatErrorText(data) {
  return data.code === 'ai_off' ? data.error : 'Error: ' + data.error;
}
