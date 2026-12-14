#!/usr/bin/env node
// Builds docs/user-manual.pdf from docs/user-manual.md: marked writes the HTML, and headless Chrome prints it, with
// page numbers and the headings as the PDF's outline. Chrome is found at CHROME_PATH, else where it usually is.
//   npm run manual
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Marked } from 'marked';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const source = join(docs, 'user-manual.md');
const target = join(docs, 'user-manual.pdf');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const JPEG_QUALITY = 0.85;
// About 270 dpi across the page
const MOST_PIXELS = 1800;

// A heading's anchor as GitHub writes it, so the contents' links work in the PDF as they do on GitHub
const slugger = () => {
  const seen = new Map();
  return text => {
    const base = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count ? `${base}-${count}` : base;
  };
};

function toHtml(markdown) {
  const slug = slugger();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const plain = this.parser.parseInline(tokens, this.parser.textRenderer);
        return `<h${depth} id="${slug(plain)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
    },
  });
  return marked.parse(markdown);
}

const MEDIA_TYPES = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml' };

// The images in the page itself, since one from a file:// URL can't be redrawn in a canvas. An image's width, as
// GitHub shows it, is the most it's printed at
const printImages = html => html.replace(/<img\b[^>]*>/g, tag => {
  const src = /\bsrc="([^"]+)"/.exec(tag)?.[1];
  const width = /\bwidth="(\d+)"/.exec(tag)?.[1];
  let out = width ? tag.replace(/\swidth="\d+"/, ` style="max-width: ${width}px"`) : tag;
  if (src && !/^[a-z]+:/i.test(src)) {
    const file = join(docs, decodeURI(src));
    const type = MEDIA_TYPES[extname(file).toLowerCase()];
    if (!type) throw new Error(`an image of a type this can't inline: ${src}`);
    out = out.replace(`src="${src}"`, `src="data:${type};base64,${readFileSync(file).toString('base64')}"`);
  }
  return out;
});

const STYLE = `
  @page { size: A4; margin: 18mm 17mm 20mm; }
  html { font: 10pt/1.45 -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif; color: #1b1f24; }
  body { margin: 0; }
  h1 { font-size: 24pt; margin: 30mm 0 4mm; line-height: 1.15; }
  h1 + p { font-size: 11pt; color: #57606a; margin-bottom: 12mm; }
  h2 { font-size: 16pt; break-before: page; margin: 0 0 4mm; padding-bottom: 2mm; border-bottom: 1px solid #d0d7de; }
  h3 { font-size: 12pt; margin: 6mm 0 2mm; }
  h4 { font-size: 10.5pt; margin: 5mm 0 1.5mm; }
  h2, h3, h4 { break-after: avoid; }
  p, li { orphans: 3; widows: 3; }
  a { color: #0550ae; text-decoration: none; }
  code { font: 8.8pt/1.4 ui-monospace, Menlo, Consolas, monospace; background: #f3f5f7; padding: 0.5pt 2.5pt; border-radius: 2pt; }
  pre { background: #f3f5f7; padding: 3mm 4mm; border-radius: 2pt; break-inside: avoid; overflow-wrap: anywhere; white-space: pre-wrap; }
  pre code { padding: 0; background: none; }
  table { border-collapse: collapse; width: 100%; margin: 3mm 0 4mm; font-size: 8.8pt; }
  th, td { border: 1px solid #d0d7de; padding: 1.5mm 2mm; text-align: left; vertical-align: top; }
  th { background: #f3f5f7; }
  tr { break-inside: avoid; }
  blockquote { margin: 3mm 0; padding: 2mm 4mm; border-left: 3pt solid #9a6700; background: #fff8c5; break-inside: avoid; }
  blockquote p { margin: 0; }
  img { display: block; margin: 4mm auto 1.5mm; max-width: 100%; max-height: 228mm; width: auto; height: auto; break-inside: avoid; border: 1px solid #d0d7de; }
  p:has(> img) { margin: 0; break-after: avoid; }
  p:has(> img) + p, img + p { margin-top: 0; text-align: center; color: #57606a; font-size: 9pt; break-before: avoid; }
  #contents + ol { columns: 2; column-gap: 10mm; }
  hr { display: none; }
`;

function page(body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>OGC API Browser: User Manual ${version}</title>
<style>${STYLE}</style>
</head>
<body>${body}</body>
</html>`;
}

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  const found = candidates.find(path => existsSync(path));
  if (!found) throw new Error('Chrome not found: set CHROME_PATH');
  return found;
}

const sleep = ms => new Promise(done => setTimeout(done, ms));

// Prints the HTML file to PDF bytes with headless Chrome, driven over the DevTools protocol on a pipe, so no port is opened
async function print(htmlFile, work) {
  // Chrome reads commands from its fd 3 and writes answers and events to its fd 4, each message ended by a NUL
  const chrome = spawn(chromePath(), ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${join(work, 'profile')}`, '--no-first-run'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [, , , toChrome, fromChrome] = chrome.stdio;
  let id = 0;
  let sessionId;
  const pending = new Map();
  const events = new Map();
  const failAll = error => {
    for (const { fail } of pending.values()) fail(error);
    pending.clear();
  };
  const handle = message => {
    if (message.id && pending.has(message.id)) {
      const { done, fail } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) fail(new Error(`${message.error.message} ${message.error.data ?? ''}`));
      else done(message.result);
    } else if (message.method && events.has(message.method)) {
      events.get(message.method)(message.params);
    }
  };
  // A message may come in many chunks, and a chunk may end one message and start the next
  let unfinished = '';
  fromChrome.setEncoding('utf8');
  fromChrome.on('data', chunk => {
    const pieces = chunk.split('\0');
    pieces[0] = unfinished + pieces[0];
    unfinished = pieces.pop();
    pieces.forEach(piece => handle(JSON.parse(piece)));
  });
  fromChrome.on('close', () => failAll(new Error('Chrome closed the DevTools pipe')));
  toChrome.on('error', failAll);
  const send = (method, params = {}) => new Promise((done, fail) => {
    pending.set(++id, { done, fail });
    toChrome.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  const once = method => new Promise(done => events.set(method, done));
  try {
    // A page of its own, whose commands and events go through the session that attaching gives
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));

    await send('Page.enable');
    const loaded = once('Page.loadEventFired');
    await send('Page.navigate', { url: pathToFileURL(htmlFile).href });
    await loaded;
    // Every image decoded, and the fonts ready, before printing. Chrome keeps a WebP's pixels losslessly in a PDF but a
    // JPEG's bytes as they are, so each screenshot is redrawn as a JPEG first, at most MOST_PIXELS wide: under half the size
    await send('Runtime.evaluate', {
      expression: `(async () => {
        await document.fonts.ready;
        const images = [...document.images];
        await Promise.all(images.map(img => img.decode().catch(() => null)));
        const missing = images.filter(img => !img.naturalWidth).map(img => img.getAttribute('src'));
        if (missing.length) return missing;
        await Promise.all(images.map(img => {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, ${MOST_PIXELS} / img.naturalWidth);
          canvas.width = Math.round(img.naturalWidth * scale);
          canvas.height = Math.round(img.naturalHeight * scale);
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          img.src = canvas.toDataURL('image/jpeg', ${JPEG_QUALITY});
          return img.decode();
        }));
        return [];
      })()`,
      awaitPromise: true,
      returnByValue: true,
    }).then(({ result, exceptionDetails }) => {
      if (exceptionDetails) throw new Error(`preparing the images: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      if (result.value?.length) throw new Error(`images that didn't load: ${result.value.join(', ')}`);
    });
    const footer = `<div style="width: 100%; font: 7.5pt -apple-system, Helvetica, Arial, sans-serif; color: #57606a; padding: 0 17mm; display: flex; justify-content: space-between;"><span>OGC API Browser ${version}: User Manual</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
    const { data } = await send('Page.printToPDF', {
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: footer,
      generateDocumentOutline: true,
      generateTaggedPDF: true,
    });
    return Buffer.from(data, 'base64');
  } finally {
    chrome.kill();
    await Promise.race([new Promise(done => chrome.once('exit', done)), sleep(3000)]);
  }
}

const work = mkdtempSync(join(tmpdir(), 'user-manual-'));
try {
  const htmlFile = join(work, 'user-manual.html');
  writeFileSync(htmlFile, page(printImages(toHtml(readFileSync(source, 'utf8')))));
  const pdf = await print(htmlFile, work);
  writeFileSync(target, pdf);
  console.log(`${target}: ${(pdf.length / 1024).toFixed(0)} KB`);
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
