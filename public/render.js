// Markdown -> HTML, matching what build-readme.sh produced with pandoc (GFM) plus its Lua filter:
// .svg images get class "diagram" and are kept together with the paragraph that introduces them.
// Raw HTML in the Markdown is not rendered (html: false), so a note cannot inject script.
//
// This file runs in the browser (web version and desktop app) and in Node (tests). It imports
// nothing: the Markdown libraries are passed in, and the caller says how a file inside the
// folder becomes a URL.

export const DOC_EXTS = new Set(['.md']);
export const IMAGE_EXTS = new Set(['.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp']);

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

// <img …> with quoted attribute values only; anything else stays text.
const IMG_TAG = /^<img((?:\s+[a-z][a-z0-9-]*(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))?)+)\s*\/?>/i;
const IMG_ATTR = /([a-z][a-z0-9-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/gi;
const IMG_WIDTH = /^\d{1,4}%?$/;
const IMG_STYLE_WIDTH = /(?:^|;)\s*width\s*:\s*(\d{1,4}(?:\.\d+)?)(%|px)\s*(?:;|$)/i;

function dirname(p) {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

function extname(p) {
  const base = p.slice(p.lastIndexOf('/') + 1);
  const i = base.lastIndexOf('.');
  return i <= 0 ? '' : base.slice(i).toLowerCase();
}

function splitUrl(url) {
  const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(url);
  return { pathname: m[1], hash: m[3] || '' };
}

function decode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

// Resolves a link written in a note against the note's own folder. Returns the path relative to
// the root, or null when it would leave the root.
function resolveRel(docRel, pathname) {
  if (pathname.startsWith('/')) return null;
  const dir = dirname(docRel);
  const parts = dir ? dir.split('/') : [];
  for (const segment of decode(pathname).split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(segment);
  }
  return parts.join('/') || null;
}

// Good and bad in a table: the words that give a column, a row or a single cell its side.
// Compared with the whole text of the cell, case ignored. "Cost", "Price" and "Trade-off" are
// left out on purpose: they are neutral as often as not.
const sides = (good, bad) => new Map([...good.map((w) => [w, 'good']), ...bad.map((w) => [w, 'bad'])]);
const COLUMN_WORDS = sides(
  ['good', 'best', 'strength', 'benefit', 'benefits'],
  ['bad', 'worst', 'weakness', 'problem', 'problems', 'catch'],
);
// The first column is the subject of the table ("Problem | Meaning | Fix"): only these count
// there, unless the table is the two sides next to each other ("Good | Bad").
const SUBJECT_WORDS = sides(['benefit', 'benefits'], []);
const ROW_WORDS = sides(['good', 'good for', 'good when', 'best for'], ['bad', 'weak point']);
const VERDICT_WORDS = sides(['best', 'good', 'better'], ['bad', 'worse', 'worst', 'poor']);

function addClass(token, name) {
  const current = token.attrGet('class');
  token.attrSet('class', current ? `${current} ${name}` : name);
}

function slugify(text) {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

const anchorFor = (hash) => `#h-${slugify(decode(hash.slice(1)))}`;

function plainText(inline) {
  return (inline.children || [])
    .filter((t) => t.type === 'text' || t.type === 'code_inline')
    .map((t) => t.content)
    .join('')
    .trim();
}

function rewriteImage(token, env) {
  const src = token.attrGet('src') || '';
  token.attrSet('loading', 'lazy');
  if (HAS_SCHEME.test(src) || src.startsWith('//')) return;
  const { pathname } = splitUrl(src);
  const rel = resolveRel(env.docRel, pathname);
  const ext = extname(pathname);
  if (!rel || !IMAGE_EXTS.has(ext)) {
    token.attrSet('src', '');
    addClass(token, 'missing');
    return;
  }
  token.attrSet('src', env.assetUrl(rel));
  if (ext === '.svg') addClass(token, 'diagram');
}

function rewriteLink(token, env) {
  const href = token.attrGet('href') || '';
  if (href.startsWith('#')) {
    token.attrSet('href', anchorFor(href));
    return;
  }
  if (HAS_SCHEME.test(href) || href.startsWith('//')) {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
    return;
  }
  const { pathname, hash } = splitUrl(href);
  const rel = resolveRel(env.docRel, pathname);
  if (rel && DOC_EXTS.has(extname(rel))) {
    token.attrSet('href', env.docUrl(rel) + (hash ? anchorFor(hash) : ''));
    token.attrSet('data-doc', rel);
    return;
  }
  // Anything else on disk is not a Markdown file: the app does not open it.
  token.attrs = (token.attrs || []).filter(([name]) => name !== 'href');
  addClass(token, 'dead-link');
  token.attrSet('title', 'Not a Markdown file: md-reader does not open it');
}

// Builds the renderer once. `MarkdownIt`, `hljs` and `taskLists` are the markdown-it constructor,
// highlight.js, and the markdown-it-task-lists plugin.
export function createRenderer({ MarkdownIt, hljs, taskLists }) {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    highlight(code, lang) {
      if (lang && hljs.getLanguage(lang)) {
        try {
          return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
        } catch {
          /* fall through to plain escaping */
        }
      }
      return '';
    },
  }).use(taskLists, { enabled: false });

  // The one piece of HTML a note may use: <img src="…" alt="…" width="…">, as GitHub shows it.
  // The tag is not passed on: it is read into the same token as ![alt](src), so the image goes
  // through rewriteImage like any other. Only src, alt, title and a width (attribute, or
  // style="width: N%") are kept, the width as an attribute since inline styles are forbidden.
  md.inline.ruler.before('html_inline', 'mdr_img', (state, silent) => {
    if (state.src.charCodeAt(state.pos) !== 0x3c /* < */) return false;
    const m = IMG_TAG.exec(state.src.slice(state.pos, state.pos + 2000));
    if (!m) return false;
    const attrs = {};
    for (const [, name, dq, sq] of m[1].matchAll(IMG_ATTR)) {
      const key = name.toLowerCase();
      if (!(key in attrs)) attrs[key] = dq ?? sq ?? '';
    }
    if (!attrs.src || !md.validateLink(attrs.src)) return false;
    if (!silent) {
      const token = state.push('image', 'img', 0);
      token.attrs = [['src', md.normalizeLink(attrs.src)], ['alt', '']];
      const alt = new state.Token('text', '', 0);
      alt.content = attrs.alt || '';
      token.children = [alt];
      token.content = alt.content;
      if (attrs.title) token.attrSet('title', attrs.title);
      const width = IMG_WIDTH.test(attrs.width || '')
        ? attrs.width
        : IMG_STYLE_WIDTH.exec(attrs.style || '')?.slice(1, 3).join('').replace(/px$/i, '');
      if (width) token.attrSet('width', width);
    }
    state.pos += m[0].length;
    return true;
  });

  // Heading ids and the outline.
  md.core.ruler.push('mdr_headings', (state) => {
    const used = new Map();
    state.env.toc = [];
    state.tokens.forEach((token, i) => {
      if (token.type !== 'heading_open') return;
      const text = plainText(state.tokens[i + 1]);
      const base = `h-${slugify(text)}`;
      const n = used.get(base) || 0;
      used.set(base, n + 1);
      const id = n ? `${base}-${n + 1}` : base;
      token.attrSet('id', id);
      const level = Number(token.tag.slice(1));
      state.env.toc.push({ level, text, id });
      if (level === 1 && !state.env.title) state.env.title = text;
    });
  });

  // Images and links: relative targets are rewritten to go through the guarded routes.
  md.core.ruler.push('mdr_urls', (state) => {
    for (const block of state.tokens) {
      if (block.type !== 'inline' || !block.children) continue;
      for (const token of block.children) {
        if (token.type === 'image') rewriteImage(token, state.env);
        else if (token.type === 'link_open') rewriteLink(token, state.env);
      }
    }
  });

  // A paragraph that is only a diagram is wrapped together with the paragraph or heading before it.
  md.core.ruler.push('mdr_diagram_blocks', (state) => {
    const tokens = state.tokens;
    const isDiagramPara = (i) =>
      tokens[i].type === 'paragraph_open' &&
      tokens[i].level === 0 &&
      tokens[i + 1]?.children?.length === 1 &&
      tokens[i + 1].children[0].type === 'image' &&
      (tokens[i + 1].children[0].attrGet('class') || '').split(' ').includes('diagram');
    for (let i = tokens.length - 3; i >= 0; i--) {
      if (!isDiagramPara(i)) continue;
      const prev = tokens[i - 1];
      const leadIn = prev && prev.level === 0 && (prev.type === 'paragraph_close' || prev.type === 'heading_close');
      const start = leadIn ? i - 3 : i;
      const open = new state.Token('html_block', '', 0);
      open.content = '<div class="diagram-block">\n';
      const close = new state.Token('html_block', '', 0);
      close.content = '</div>\n';
      tokens.splice(i + 3, 0, close);
      tokens.splice(start, 0, open);
    }
  });

  // Good and bad in tables (study.css paints them green with a circled plus, red with a circled
  // minus). A column whose header is a word of COLUMN_WORDS, or a row whose first cell is one of
  // ROW_WORDS, gives its cells "good" or "bad" plus "mark", the class that draws the icon; the
  // header or label cell gets the colour alone. Any other cell that is one verdict word
  // ("**Best**", "Bad") gets the colour alone too. A row wins over a column.
  md.core.ruler.push('mdr_polarity', (state) => {
    // The whole text of a cell as a word of the lists: one space between words, no colon at the end.
    const word = (inline) => plainText(inline).toLowerCase().replace(/\s+/g, ' ').replace(/\s*[:.!]+$/, '');
    let head = [];
    let columns = [];
    let col = 0;
    let row;
    state.tokens.forEach((token, i) => {
      if (token.type === 'table_open') {
        head = [];
        columns = [];
      } else if (token.type === 'tr_open') {
        col = 0;
        row = undefined;
      } else if (token.type === 'th_open') head.push([token, word(state.tokens[i + 1])]);
      else if (token.type === 'thead_close') {
        columns = head.map(([, text]) => COLUMN_WORDS.get(text));
        // The first column is a side only for a subject word, or next to its opposite ("Good | Bad").
        const paired = columns[0] && columns.some((side) => side && side !== columns[0]);
        if (!paired) columns[0] = SUBJECT_WORDS.get(head[0]?.[1]);
        head.forEach(([th], n) => columns[n] && addClass(th, columns[n]));
      } else if (token.type === 'td_open') {
        const inline = state.tokens[i + 1];
        const text = word(inline);
        const first = col === 0;
        if (first && ROW_WORDS.has(text)) {
          row = ROW_WORDS.get(text);
          addClass(token, row);
        } else if (text && (row || columns[col])) addClass(token, `${row || columns[col]} mark`);
        else if (!first && VERDICT_WORDS.has(text) && !inline.children.some((t) => t.type === 'code_inline')) {
          addClass(token, VERDICT_WORDS.get(text)); // a value written as code is not a verdict
        }
        col += 1;
      }
    });
  });

  // Column alignment as a class instead of an inline style, so the page can forbid inline styles.
  for (const rule of ['th_open', 'td_open']) {
    md.renderer.rules[rule] = (tokens, idx, options, env, self) => {
      const token = tokens[idx];
      const align = /text-align:\s*(left|right|center)/.exec(token.attrGet('style') || '');
      if (token.attrs) token.attrs = token.attrs.filter(([name]) => name !== 'style');
      if (align) addClass(token, `align-${align[1]}`);
      return self.renderToken(tokens, idx, options);
    };
  }

  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n';
  md.renderer.rules.table_close = () => '</table></div>\n';

  // docRel: the note's path inside its folder. assetUrl(rel) and docUrl(rel) turn the path of an
  // image or of another note (both relative to the folder) into a URL.
  return function render(source, { docRel, assetUrl, docUrl }) {
    const env = { docRel, assetUrl, docUrl };
    const html = md.render(source, env);
    const name = docRel.slice(docRel.lastIndexOf('/') + 1);
    return { title: env.title || name.replace(/\.[^.]+$/, ''), html, toc: env.toc };
  };
}
