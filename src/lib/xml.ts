/**
 * Escapes text placed inside prompt XML tags so document content cannot
 * close a tag early (e.g. a source containing "</sources>") and inject instructions.
 */
export function escapeXml(value: string): string {
  return value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
}
