import { hasXmlForbiddenChars, validateUrl } from '../../extension/lib/schema.js';

const HTML_ESCAPES = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
});

const XML_ESCAPES = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
});

export function escapeHtml(value) {
  const text = String(value);
  if (hasXmlForbiddenChars(text)) {
    throw new Error('value contains characters forbidden in XML');
  }
  return text.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

export function escapeXml(value) {
  const text = String(value);
  if (hasXmlForbiddenChars(text)) {
    throw new Error('value contains characters forbidden in XML');
  }
  return text.replace(/[&<>"']/g, (character) => XML_ESCAPES[character]);
}

export function assertSafeHttpUrl(value) {
  const result = validateUrl(value);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}
