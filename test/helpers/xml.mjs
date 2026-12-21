function fail(message, position) {
  throw new Error(`${message} at offset ${position}`);
}

export function assertWellFormedXml(xml) {
  if (typeof xml !== 'string') {
    throw new TypeError('XML must be a string');
  }

  let offset = 0;
  for (const character of xml) {
    const code = character.codePointAt(0);
    if (
      (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
      (code >= 0xd800 && code <= 0xdfff) ||
      code === 0xfffe ||
      code === 0xffff
    ) {
      fail('forbidden XML character', offset);
    }
    offset += character.length;
  }

  const length = xml.length;
  let position = 0;
  let rootSeen = false;
  const stack = [];

  function skipWhitespace() {
    while (position < length && /\s/.test(xml[position])) {
      position += 1;
    }
  }

  function readName() {
    const start = position;
    if (!/[A-Za-z_:]/.test(xml[position] ?? '')) {
      fail('expected XML name', position);
    }
    position += 1;
    while (position < length && /[A-Za-z0-9_:.-]/.test(xml[position])) {
      position += 1;
    }
    return xml.slice(start, position);
  }

  function checkEntities(text, basePosition) {
    let cursor = 0;
    while (cursor < text.length) {
      const amp = text.indexOf('&', cursor);
      if (amp === -1) {
        break;
      }
      const semicolon = text.indexOf(';', amp + 1);
      if (semicolon === -1) {
        fail('unterminated entity reference', basePosition + amp);
      }
      const entity = text.slice(amp + 1, semicolon);
      if (!/^(?:amp|lt|gt|quot|apos|#\d+|#x[0-9A-Fa-f]+)$/.test(entity)) {
        fail(`invalid entity &${entity};`, basePosition + amp);
      }
      cursor = semicolon + 1;
    }
  }

  while (position < length) {
    const nextTag = xml.indexOf('<', position);
    if (nextTag === -1) {
      const text = xml.slice(position);
      if (stack.length === 0) {
        if (text.trim().length > 0) {
          fail('text outside root element', position);
        }
      } else {
        checkEntities(text, position);
        if (text.includes(']]>')) {
          fail(']]> is not allowed in text', position);
        }
      }
      position = length;
      break;
    }

    if (nextTag > position) {
      const text = xml.slice(position, nextTag);
      if (stack.length === 0) {
        if (text.trim().length > 0) {
          fail('text outside root element', position);
        }
      } else {
        checkEntities(text, position);
        if (text.includes(']]>')) {
          fail(']]> is not allowed in text', position);
        }
      }
      position = nextTag;
    }

    if (xml.startsWith('<?', position)) {
      const end = xml.indexOf('?>', position + 2);
      if (end === -1) {
        fail('unterminated processing instruction', position);
      }
      position = end + 2;
      continue;
    }

    if (xml.startsWith('<!--', position)) {
      const end = xml.indexOf('-->', position + 4);
      if (end === -1) {
        fail('unterminated comment', position);
      }
      position = end + 3;
      continue;
    }

    if (xml.startsWith('<![CDATA[', position)) {
      if (stack.length === 0) {
        fail('CDATA outside root element', position);
      }
      const end = xml.indexOf(']]>', position + 9);
      if (end === -1) {
        fail('unterminated CDATA section', position);
      }
      position = end + 3;
      continue;
    }

    if (xml.startsWith('</', position)) {
      position += 2;
      skipWhitespace();
      const name = readName();
      skipWhitespace();
      if (xml[position] !== '>') {
        fail('expected > after closing tag name', position);
      }
      position += 1;
      const open = stack.pop();
      if (open !== name) {
        fail(`mismatched closing tag </${name}>`, position);
      }
      continue;
    }

    position += 1;
    const name = readName();
    const attributes = new Set();
    let selfClosing = false;

    if (stack.length === 0) {
      if (rootSeen) {
        fail('multiple root elements', position);
      }
      rootSeen = true;
    }

    while (true) {
      skipWhitespace();
      if (xml.startsWith('/>', position)) {
        position += 2;
        selfClosing = true;
        break;
      }
      if (xml[position] === '>') {
        position += 1;
        break;
      }
      const attributeName = readName();
      if (attributes.has(attributeName)) {
        fail(`duplicate attribute ${attributeName}`, position);
      }
      attributes.add(attributeName);
      skipWhitespace();
      if (xml[position] !== '=') {
        fail('expected = after attribute name', position);
      }
      position += 1;
      skipWhitespace();
      const quote = xml[position];
      if (quote !== '"' && quote !== "'") {
        fail('expected quoted attribute value', position);
      }
      position += 1;
      const end = xml.indexOf(quote, position);
      if (end === -1) {
        fail('unterminated attribute value', position);
      }
      const value = xml.slice(position, end);
      if (value.includes('<')) {
        fail('raw < in attribute value', position);
      }
      checkEntities(value, position);
      position = end + 1;
    }

    if (!selfClosing) {
      stack.push(name);
    }
  }

  if (!rootSeen) {
    fail('no root element', position);
  }
  if (stack.length > 0) {
    fail(`unclosed elements: ${stack.join(', ')}`, position);
  }

  return xml;
}
