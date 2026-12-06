export const NO_ANSWER_TEXT = "Orion couldn't produce an answer this time. Please try again.";

// The text to show for a /chat response: never raw JSON.
export function pickAnswer(data) {
  const responseObj = data.response || data;
  const answer = typeof responseObj === 'string'
    ? responseObj
    : responseObj.answer || responseObj.response;
  return typeof answer === 'string' && answer.trim() ? answer : NO_ANSWER_TEXT;
}

// AI notices are guidance (switched off, no key saved, the user's provider
// said no), worded by the server: shown as they are, without "Error:".
const AI_NOTICE_CODES = new Set([
  'ai_off', 'no_ai_key', 'bad_key', 'bad_model', 'rate_limited', 'provider_error', 'model_unsuitable',
]);

// The text chat shows when a reply is an error.
export function chatErrorText(data) {
  return AI_NOTICE_CODES.has(data.code) ? data.error : 'Error: ' + data.error;
}
