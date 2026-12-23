import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { pictureSource } from '../chats/markdown-content';
import { captionHidesPath } from '../chats/markdown-image';
import { wrapSpacedPaths } from '../chats/markdown-paths';

interface MarkdownNode {
  type: string;
  children?: MarkdownNode[];
  value?: string;
  identifier?: string;
  lang?: string | null;
  meta?: string | null;
  align?: unknown[] | null;
  url?: string;
  alt?: string | null;
  title?: string | null;
}

const DRAWN_LANGUAGE = /^[\w+-]+$/;
const VISIBLE = /[^\s\p{Cf}]/u;
const DRAWN_WITHOUT_TEXT = new Set([
  'image',
  'imageReference',
  'footnoteReference',
]);

/** The text as the document's own renderer parses it. */
function parse(text: string): MarkdownNode {
  let root: MarkdownNode = { type: 'root' };
  const take = () => (tree: MarkdownNode) => {
    root = { ...tree };
    tree.children = [];
  };
  ReactMarkdown({
    children: wrapSpacedPaths(text),
    remarkPlugins: [remarkGfm, take],
  });
  return root;
}

function drawsSomething(node: MarkdownNode): boolean {
  return (
    DRAWN_WITHOUT_TEXT.has(node.type) ||
    (node.value !== undefined && VISIBLE.test(node.value)) ||
    (node.children ?? []).some(drawsSomething)
  );
}

function hidesPicture(alt: string, { url = '', title }: MarkdownNode): boolean {
  const source = pictureSource(url);
  return (
    Boolean(title) ||
    (source === '' ? url !== '' : captionHidesPath(source, alt))
  );
}

function isDefinition(node: MarkdownNode): boolean {
  return node.type === 'definition' || node.type === 'footnoteDefinition';
}

/**
 * Whether a part of a document disappears without a trace once it is drawn as
 * Markdown: a link definition or a footnote nothing uses, the words after a
 * code block's language, a table row's cells past its header, a link with no
 * text, a picture's path where only its caption is drawn. A link's address is
 * not counted.
 */
export function hidesSource(text: string): boolean {
  const root = parse(text);
  const unused = new Map<string, MarkdownNode>();
  const addresses = new Map<string, MarkdownNode>();
  let hidden = false;

  const collect = (node: MarkdownNode): void => {
    if (isDefinition(node)) {
      const key = `${node.type}:${node.identifier}`;
      if (unused.has(key)) {
        hidden = true;
      } else {
        unused.set(key, node);
        if (node.type === 'definition') {
          addresses.set(`${node.identifier}`, node);
        }
      }
    }
    node.children?.forEach(collect);
  };
  const visit = (node: MarkdownNode): void => {
    if (isDefinition(node)) {
      return;
    }
    if (node.type === 'linkReference' || node.type === 'imageReference') {
      unused.delete(`definition:${node.identifier}`);
    } else if (node.type === 'footnoteReference') {
      const key = `footnoteDefinition:${node.identifier}`;
      const note = unused.get(key);
      unused.delete(key);
      note?.children?.forEach(visit);
    } else if (node.type === 'code') {
      hidden ||=
        Boolean(node.meta) ||
        (Boolean(node.lang) && !DRAWN_LANGUAGE.test(node.lang ?? ''));
    } else if (node.type === 'table') {
      const columns = node.align?.length ?? 0;
      hidden ||= (node.children ?? []).some((row) =>
        (row.children ?? []).slice(columns).some(drawsSomething),
      );
    }
    if (node.type === 'image' || node.type === 'imageReference') {
      const address =
        node.type === 'image' ? node : addresses.get(`${node.identifier}`);
      hidden ||= address !== undefined && hidesPicture(node.alt ?? '', address);
    }
    if (node.type === 'link' || node.type === 'linkReference') {
      hidden ||= !drawsSomething(node);
    }
    node.children?.forEach(visit);
  };

  collect(root);
  visit(root);
  return hidden || unused.size > 0;
}
