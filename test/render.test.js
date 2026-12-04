import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import hljs from 'highlight.js/lib/common';
import { createRenderer } from '../public/render.js';

const renderMarkdown = createRenderer({ MarkdownIt, hljs, taskLists });
const enc = encodeURIComponent;
const render = (src, docRel = 'notes/p3l1.md') =>
  renderMarkdown(src, {
    docRel,
    assetUrl: (rel) => `/asset?root=r1&path=${enc(rel)}`,
    docUrl: (rel) => `/?root=r1&path=${enc(rel)}`,
  });

test('title, heading ids and outline', () => {
  const { title, toc, html } = render('# P3L1: scheduling\n\n## Part 1 — What\n\n## Part 1 — What\n');
  assert.equal(title, 'P3L1: scheduling');
  assert.deepEqual(toc.map((h) => h.id), ['h-p3l1-scheduling', 'h-part-1-what', 'h-part-1-what-2']);
  assert.match(html, /<h2 id="h-part-1-what">/);
});

test('title falls back to the file name', () => {
  assert.equal(render('text only', 'sub/my-note.md').title, 'my-note');
});

test('GFM tables, with alignment as a class and no inline style', () => {
  const { html } = render('| a | b |\n|---|--:|\n| 1 | 2 |\n');
  assert.match(html, /<div class="table-wrap"><table>/);
  assert.match(html, /<td class="align-right">2<\/td>/);
  assert.doesNotMatch(html, /style=/);
});

test('relative images go through /asset; svg becomes a diagram kept with its lead-in', () => {
  const { html } = render('Lead in.\n\n![alt](diagrams/x.svg)\n\nAfter.\n');
  assert.match(html, /src="\/asset\?root=r1&amp;path=notes%2Fdiagrams%2Fx\.svg"/);
  assert.match(html, /<div class="diagram-block">\n<p>Lead in\.<\/p>\n<p><img [^>]*class="diagram"[^>]*><\/p>\n<\/div>/);
  assert.match(html, /<\/div>\n<p>After\.<\/p>/);
});

test('images outside the folder or of another type are dropped', () => {
  assert.match(render('![x](../../etc/passwd.png)', 'a.md').html, /src=""/);
  assert.match(render('![x](/etc/x.png)').html, /src=""/);
  assert.match(render('![x](notes.pdf)').html, /src=""/);
});

test('links: other notes open in the app, other files are inert, web links open in a new tab', () => {
  const { html } = render('[n](../other/b.md#Part-2) [p](a-study.pdf) [w](https://example.com) [s](#Part 1)'.replace('#Part 1', '#part-1'));
  assert.match(html, /href="\/\?root=r1&amp;path=other%2Fb\.md#h-part-2" data-doc="other\/b\.md"/);
  assert.match(html, /<a class="dead-link" title="[^"]+">p<\/a>/);
  assert.match(html, /href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /href="#h-part-1"/);
});

test('raw HTML and script URLs in a note are not rendered', () => {
  const { html } = render('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))');
  assert.doesNotMatch(html, /<script|<img|href="javascript/);
});

test('an <img> tag is read as an image: guarded src, width as an attribute, nothing else kept', () => {
  const { html } = render(
    '<img src="figs/fig1.png" alt="Fig. 1, Part 1" style="width:85%" onerror="alert(1)" class="x">\n',
  );
  assert.match(html, /<p><img src="\/asset\?root=r1&amp;path=notes%2Ffigs%2Ffig1\.png" alt="Fig\. 1, Part 1" width="85%" loading="lazy"><\/p>/);
  assert.doesNotMatch(html, /style=|onerror|class=/);
  assert.match(render('<img src="a.png" width="300"/>').html, /width="300"/);
  assert.match(render("<img src='a.png' style='color:red; width: 40px'>").html, /width="40"/);
  assert.doesNotMatch(render('<img src="a.png" style="width:expression(1)">').html, /width=/);
  assert.match(render('<img alt="x" src="d/x.svg">').html, /class="diagram"/);
  assert.match(render('<img src="../../etc/passwd.png">', 'a.md').html, /src="" alt="" loading="lazy" class="missing"/);
  assert.match(render('<img src="notes.pdf">').html, /src=""/);
  assert.doesNotMatch(render('<img src="javascript:alert(1)">').html, /<img/);
  assert.doesNotMatch(render('<img alt="no src">').html, /<img/);
  assert.match(render('`<img src="a.png">`').html, /<code>&lt;img/);
});

test('code blocks are highlighted when the language is known', () => {
  const { html } = render('```c\nint main(void) { return 0; }\n```\n');
  assert.match(html, /<pre><code class="language-c">.*hljs-/s);
});
