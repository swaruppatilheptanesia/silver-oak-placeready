/**
 * HTML → PDF with headless Chrome (SR 18). One shared browser per process, launched lazily and
 * relaunched if it dies; at most MAX_PAGES renders run at once (the rest queue).
 * Production: set PUPPETEER_EXECUTABLE_PATH to a system Chrome/Chromium if the bundled download
 * isn't available on the server.
 */
import puppeteer, { type Browser } from 'puppeteer';
import { logger } from '../../../config/logger';

const MAX_PAGES = 2;
const RENDER_TIMEOUT_MS = 180_000;

let browserP: Promise<Browser> | null = null;
let active = 0;
const waiting: (() => void)[] = [];

function browser(): Promise<Browser> {
  if (!browserP) {
    browserP = puppeteer
      .launch({
        headless: true,
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
      })
      .then((b) => {
        b.on('disconnected', () => {
          browserP = null;
        });
        return b;
      })
      .catch((err) => {
        browserP = null;
        throw err;
      });
  }
  return browserP;
}

async function slot(): Promise<() => void> {
  if (active >= MAX_PAGES) await new Promise<void>((resolve) => waiting.push(resolve));
  active += 1;
  return () => {
    active -= 1;
    waiting.shift()?.();
  };
}

export interface PdfOptions {
  footerLeft: string;
  footerRight?: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Render a full HTML document to an A4 PDF with a small running footer and page numbers. */
export async function renderPdf(html: string, opts: PdfOptions): Promise<Buffer> {
  const release = await slot();
  let page: Awaited<ReturnType<Browser['newPage']>> | null = null;
  try {
    page = await (await browser()).newPage();
    await page.setContent(html, { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS });
    await page.evaluate('document.fonts.ready');
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      timeout: RENDER_TIMEOUT_MS,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;padding:0 18mm;font-family:Helvetica,Arial,sans-serif;font-size:7.5px;color:#a0a4ad;display:flex;justify-content:space-between">
        <span>${esc(opts.footerLeft)}</span><span>${esc(opts.footerRight ?? '')}${opts.footerRight ? ' · ' : ''}<span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    });
    return Buffer.from(pdf);
  } catch (err) {
    logger.error({ err }, 'PDF render failed');
    throw err;
  } finally {
    await page?.close().catch(() => undefined);
    release();
  }
}
