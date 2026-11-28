export const NO_ANSWER_TEXT = "Orion couldn't produce an answer this time. Please try again.";

// The text to show for a /chat response: never raw JSON.
export function pickAnswer(data) {
  const responseObj = data.response || data;
  const answer = typeof responseObj === 'string'
    ? responseObj
    : responseObj.answer || responseObj.response;
  return typeof answer === 'string' && answer.trim() ? answer : NO_ANSWER_TEXT;
}
