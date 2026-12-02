const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// For text placed inside HTML, including attribute values.
export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, c => ENTITIES[c]);
}
