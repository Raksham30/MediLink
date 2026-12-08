import React from 'react';

/**
 * Parses safe inline bold (**text**) segments into React nodes without HTML injection.
 * Raw HTML tags, scripts, and links are rendered strictly as plain text.
 */
function renderInlineBold(text, keyPrefix) {
  const str = String(text || '');
  const parts = str.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={`${keyPrefix}-b-${idx}`}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
  });
}

/**
 * Parses sanitized Markdown into safe structured blocks:
 * - Headings (#, ##, ###)
 * - Unordered lists (- or *)
 * - Paragraphs with inline **bold**
 * Never uses dangerouslySetInnerHTML, never renders raw HTML, scripts, or auto-links.
 */
export function parseSafeMarkdownBlocks(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  const lines = text.split('\n');
  const blocks = [];
  let listItems = [];

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: 'list', items: listItems });
      listItems = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2],
      });
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
      continue;
    }

    flushList();
    blocks.push({ type: 'paragraph', text: trimmed });
  }

  flushList();
  return blocks;
}

export function SanitizedMarkdown({ content }) {
  const blocks = parseSafeMarkdownBlocks(content);
  if (blocks.length === 0) return null;

  return (
    <div className="ai-markdown">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          const Tag = block.level === 1 ? 'h3' : block.level === 2 ? 'h4' : 'h5';
          return (
            <Tag key={`h-${idx}`} className="ai-md-heading">
              {renderInlineBold(block.text, `h-${idx}`)}
            </Tag>
          );
        }
        if (block.type === 'list') {
          return (
            <ul key={`ul-${idx}`} className="ai-md-list">
              {block.items.map((item, liIdx) => (
                <li key={`li-${idx}-${liIdx}`}>
                  {renderInlineBold(item, `li-${idx}-${liIdx}`)}
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={`p-${idx}`} className="ai-md-paragraph">
            {renderInlineBold(block.text, `p-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}
