// Content the user can type into. A textarea's text node holds its value in
// React-controlled forms, and contenteditable text is whatever the user wrote,
// so neither may end up in a breadcrumb. Script/style content is never a label.
const EXCLUDED =
  'textarea, select, [contenteditable]:not([contenteditable="false"]), script, style';

/**
 * The clicked element's label text for a breadcrumb: its visible text, trimmed
 * and capped at `max` characters, never including anything the user typed.
 * Clicking inside an editable element records no text at all.
 */
export function elementLabelText(el: Element, max = 100): string {
  if (el.closest(EXCLUDED)) return '';
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(EXCLUDED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let text = '';
  // Collect a little past `max` so trimming leading whitespace can't cut it short.
  while (text.length < max * 2 && walker.nextNode()) text += walker.currentNode.nodeValue ?? '';
  return text.replace(/\s+/g, ' ').trim().slice(0, max);
}
