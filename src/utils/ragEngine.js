import { GoogleGenerativeAI, TaskType } from "@google/generative-ai";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import JSZip from "jszip";

// Shared by every cancellable loop (embedding batches, multi-page OCR) — an
// explicit early-exit check between iterations, on top of passing the signal
// into the underlying fetch/SDK call, so a cancellation lands immediately
// rather than after whatever request happened to be in flight finishes.
const throwIfAborted = (signal) => {
  if (signal?.aborted) {
    const err = new Error('Cancelled.');
    err.name = 'AbortError';
    throw err;
  }
};

// 0. API KEY VALIDATION
// A plain models.list call: free, no generation cost, just confirms the key
// is accepted before the user starts indexing or chatting with it.
export const testApiKey = async (apiKey) => {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message || `Request failed (${res.status})`);
  }
  return true;
};

// Hardcoded preset lists go stale the moment Google renames or retires a
// model (as gemini-2.5-* just did) — this hits the live catalog for this key
// instead of guessing, and filters to models that actually support chat
// generation (as opposed to embedding-only models).
export const listAvailableModels = async (apiKey) => {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error?.message || `Request failed (${res.status})`);
  }
  return (body?.models || [])
    .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
    .map(m => ({
      name: (m.name || '').replace(/^models\//, ''),
      displayName: m.displayName || m.name,
    }));
};

// 1. DATABASE SETUP (IndexedDB)
const DB_NAME = 'SpecificationRAG_DB';
const DB_VERSION = 1;

export const initDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('documents')) {
        db.createObjectStore('documents', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('chunks')) {
        const chunkStore = db.createObjectStore('chunks', { keyPath: 'id' });
        chunkStore.createIndex('docId', 'docId', { unique: false });
      }
    };
    
    request.onsuccess = (event) => {
      resolve(event.target.result);
    };
    
    request.onerror = (event) => {
      reject(event.target.error);
    };
  });
};

export const saveDocumentToDB = async (doc, chunks) => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['documents', 'chunks'], 'readwrite');
    const docStore = tx.objectStore('documents');
    const chunkStore = tx.objectStore('chunks');
    
    docStore.put(doc);
    chunks.forEach(chunk => {
      chunkStore.put(chunk);
    });
    
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

export const loadDocumentsFromDB = async () => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('documents', 'readonly');
    const store = tx.objectStore('documents');
    const request = store.getAll();
    
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const loadChunksFromDB = async () => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('chunks', 'readonly');
    const store = tx.objectStore('chunks');
    const request = store.getAll();
    
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const deleteDocumentFromDB = async (docId) => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['documents', 'chunks'], 'readwrite');
    const docStore = tx.objectStore('documents');
    const chunkStore = tx.objectStore('chunks');
    
    docStore.delete(docId);
    
    const index = chunkStore.index('docId');
    const request = index.openCursor(IDBKeyRange.only(docId));
    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

export const clearAllFromDB = async () => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['documents', 'chunks'], 'readwrite');
    tx.objectStore('documents').clear();
    tx.objectStore('chunks').clear();
    
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

// 2. FILE PARSING
// One central router: each format handler below just returns plain text,
// which then flows into the same chunkText/embedding pipeline regardless of
// source format. Adding a new format means adding one handler + one FILE_HANDLERS
// entry — nothing else in the RAG pipeline needs to change.
export const SUPPORTED_FORMATS_LABEL =
  'PDF (incl. scanned), DOCX, PPTX, ODT, XLSX, XLSM, XLS, CSV, TXT, MD, RTF, JSON, HTML, and images (JPG, PNG, WEBP)';

const readAsText = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = (e) => resolve(e.target.result);
  reader.onerror = reject;
  reader.readAsText(file);
});

const readAsArrayBuffer = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = (e) => resolve(e.target.result);
  reader.onerror = reject;
  reader.readAsArrayBuffer(file);
});

const readAsDataURL = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = (e) => resolve(e.target.result);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

// Lazy load PDFJS from CDN to bypass Vite bundler worker issues.
const ensurePdfJs = async () => {
  if (!window.pdfjsLib) {
    await new Promise((res, rej) => {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js';
      script.onload = () => {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
        res();
      };
      script.onerror = rej;
      document.head.appendChild(script);
    });
  }
  return window.pdfjsLib;
};

const ocrImageData = async (base64Data, mimeType, apiKey, signal) => {
  if (!apiKey) {
    throw new Error('API Key is required to scan images/scanned pages using Gemini OCR.');
  }
  throwIfAborted(signal);
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ model: DEFAULT_GENERATION_MODEL });
  const result = await model.generateContent([
    { inlineData: { data: base64Data, mimeType } },
    "Extract all text, table columns, numbers, dimensions, and detailed specifications from this document scan. Be extremely accurate. Keep titles and layout readable as Markdown."
  ], signal ? { signal } : undefined);
  const response = await result.response;
  return response.text();
};

const extractFromImage = async (file, apiKey, signal) => {
  const extension = file.name.split('.').pop().toLowerCase();
  const dataUrl = await readAsDataURL(file);
  const base64Data = dataUrl.split(',')[1];
  const mimeType = file.type || `image/${extension}`;
  return ocrImageData(base64Data, mimeType, apiKey, signal);
};

// A digital PDF yields dozens+ chars/page of extractable text; a scanned PDF
// (photographed or printed-then-scanned pages) yields ~nothing from pdf.js's
// text layer even though the page clearly has content. Below this average,
// treat it as a scan and OCR the rendered pages instead of indexing near-blanks.
const MIN_TEXT_CHARS_PER_PAGE = 20;

const renderPdfPageToPngBase64 = async (pdf, pageNum, scale = 2) => {
  const page = await pdf.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toDataURL('image/png').split(',')[1];
};

const extractFromPdf = async (file, apiKey, signal) => {
  const pdfjsLib = await ensurePdfJs();
  const typedarray = new Uint8Array(await readAsArrayBuffer(file));
  const pdf = await pdfjsLib.getDocument({ data: typedarray }).promise;

  let fullText = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    throwIfAborted(signal);
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map(item => item.str).join(' ');
    fullText += `[Page ${i}]\n${pageText}\n\n`;
  }

  if (fullText.trim().length >= pdf.numPages * MIN_TEXT_CHARS_PER_PAGE) {
    return fullText.trim();
  }

  // Little to no extractable text — this is a scanned PDF, not digital text.
  // Render each page as an image and OCR it instead of silently indexing an
  // effectively empty document.
  if (!apiKey) {
    throw new Error('This PDF appears to be scanned (no extractable text). An API key is required to OCR it with Gemini.');
  }
  let ocrText = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    throwIfAborted(signal);
    const base64 = await renderPdfPageToPngBase64(pdf, i);
    const pageText = await ocrImageData(base64, 'image/png', apiKey, signal);
    ocrText += `[Page ${i} - OCR]\n${pageText}\n\n`;
  }
  return ocrText.trim();
};

// mammoth's extractRawText flattens tables into one cell per line with no
// row/column labeling — exactly the "quantities separated from their
// components" problem the spreadsheet handler exists to avoid. Using
// convertToHtml instead and walking the real <table> structure keeps each
// row's cells attached to their column headers, matching the same
// "Label: value | Label: value" format used for spreadsheets and ODT tables.
const extractFromDocx = async (file) => {
  const arrayBuffer = await readAsArrayBuffer(file);
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer });
  const doc = new DOMParser().parseFromString(html, 'text/html');

  const lines = [];
  Array.from(doc.querySelectorAll('table')).forEach((table, tableIdx) => {
    const label = `Table ${tableIdx + 1}`;
    const rows = Array.from(table.querySelectorAll('tr'));
    let headerCells = null;
    rows.forEach((row, rowIdx) => {
      const cells = Array.from(row.querySelectorAll('td, th')).map(c => c.textContent.trim());
      if (rowIdx === 0) { headerCells = cells; return; }
      const pairs = cells
        .map((val, i) => {
          const colLabel = headerCells && headerCells[i] ? headerCells[i] : `Col ${i + 1}`;
          return val ? `${colLabel}: ${val}` : null;
        })
        .filter(Boolean);
      if (pairs.length > 0) lines.push(`${label}: ${pairs.join(' | ')}`);
    });
  });

  // Non-table content, in document order (tables are pulled out above).
  Array.from(doc.body.children).forEach((el) => {
    if (el.tagName.toLowerCase() === 'table') return;
    const text = el.textContent.trim();
    if (text) lines.push(text);
  });

  return lines.join('\n');
};

// PPTX is a zip of per-slide XML; text runs always live in <a:t> nodes
// regardless of slide layout, so this is stable across real-world decks
// (unlike legacy binary .ppt, which has no such well-defined structure).
const extractFromPptx = async (file) => {
  const zip = await JSZip.loadAsync(await readAsArrayBuffer(file));
  const slidePaths = Object.keys(zip.files)
    .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)\.xml/)[1]) - Number(b.match(/slide(\d+)\.xml/)[1]));

  const slides = [];
  for (const path of slidePaths) {
    const xml = await zip.files[path].async('text');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const text = Array.from(doc.getElementsByTagName('a:t')).map(n => n.textContent).join(' ').trim();
    if (text) {
      const slideNum = path.match(/slide(\d+)\.xml/)[1];
      slides.push(`[Slide ${slideNum}]\n${text}`);
    }
  }
  return slides.join('\n\n');
};

// ODT is a zip with the document body in content.xml. Table rows are walked
// explicitly (table:table-row / table:table-cell) so a schedule embedded in
// an ODT keeps the same row/column relationship as the spreadsheet handler,
// instead of losing it to a flat paragraph dump.
const extractFromOdt = async (file) => {
  const zip = await JSZip.loadAsync(await readAsArrayBuffer(file));
  const contentFile = zip.files['content.xml'];
  if (!contentFile) {
    throw new Error('Could not find content.xml inside this .odt — the file may be corrupted.');
  }
  const xml = await contentFile.async('text');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');

  const lines = [];
  const cellsAlreadyCaptured = new Set();

  Array.from(doc.getElementsByTagName('table:table')).forEach((table) => {
    const tableName = table.getAttribute('table:name') || 'Table';
    Array.from(table.getElementsByTagName('table:table-row')).forEach((row) => {
      const cells = Array.from(row.getElementsByTagName('table:table-cell'));
      const values = cells.map(c => c.textContent.trim()).filter(Boolean);
      cells.forEach(c => cellsAlreadyCaptured.add(c));
      if (values.length > 0) {
        lines.push(`${tableName}: ${values.join(' | ')}`);
      }
    });
  });

  const isInsideCapturedCell = (node) => {
    let current = node.parentNode;
    while (current) {
      if (cellsAlreadyCaptured.has(current)) return true;
      current = current.parentNode;
    }
    return false;
  };

  Array.from(doc.getElementsByTagName('text:p'))
    .concat(Array.from(doc.getElementsByTagName('text:h')))
    .forEach((p) => {
      if (isInsideCapturedCell(p)) return;
      const text = p.textContent.trim();
      if (text) lines.push(text);
    });

  return lines.join('\n');
};

// Converts every sheet into one line per row, e.g.
// "Sheet: Concrete Schedule | Item: Foundation | Grade: C40/20 | Qty: 120 m3"
// so a quantity always stays attached to the row it belongs to, instead of
// being flattened into a blob that loses the row/column relationship.
const extractFromSpreadsheet = async (file, extension) => {
  const workbook = extension === 'csv'
    ? XLSX.read(await readAsText(file), { type: 'string' })
    : XLSX.read(await readAsArrayBuffer(file), { type: 'array' });

  const lines = [];
  for (const sheetName of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', blankrows: false });
    if (rows.length === 0) continue;

    const headers = rows[0].map((h, i) => (h === '' || h == null) ? `Col ${i + 1}` : String(h).trim());
    const dataRows = rows.length > 1 ? rows.slice(1) : rows;

    dataRows.forEach((row) => {
      const pairs = headers
        .map((label, i) => {
          const value = row[i];
          return (value === '' || value == null) ? null : `${label}: ${value}`;
        })
        .filter(Boolean);
      if (pairs.length > 0) {
        lines.push(`Sheet: ${sheetName} | ${pairs.join(' | ')}`);
      }
    });
  }
  return lines.join('\n');
};

const extractFromJson = async (file) => {
  const raw = await readAsText(file);
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
};

const extractFromHtml = async (file) => {
  const raw = await readAsText(file);
  // textContent alone drops the whitespace between block elements (e.g.
  // "</h1><p>" -> "TitleParagraph" with no separator), so inject a newline
  // after common block tags before extracting text.
  const withBreaks = raw.replace(/<\/(p|div|h[1-6]|li|tr|br|section|article|header|footer|table)\s*>/gi, '$&\n');
  const parsed = new DOMParser().parseFromString(withBreaks, 'text/html');
  return (parsed.body?.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
};

// Minimal RTF -> plain text: strips control words/groups instead of pulling in
// a dedicated RTF parser dependency for what's usually simple text content.
const extractFromRtf = async (file) => {
  const raw = await readAsText(file);
  return raw
    // Non-content destination groups (font/color tables, stylesheets, doc
    // info, embedded objects) hold plain-looking text like font names that
    // isn't part of the document — drop the whole group, not just the \tag.
    .replace(/\{\\(fonttbl|colortbl|stylesheet|info|generator|pict|object|\*)[^{}]*(\{[^{}]*\}[^{}]*)*\}/gi, ' ')
    .replace(/\\par[d]?\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\\'[0-9a-fA-F]{2}/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

const FILE_HANDLERS = {
  txt: (file) => readAsText(file),
  md: (file) => readAsText(file),
  json: (file) => extractFromJson(file),
  html: (file) => extractFromHtml(file),
  htm: (file) => extractFromHtml(file),
  rtf: (file) => extractFromRtf(file),
  pdf: (file, apiKey, ext, signal) => extractFromPdf(file, apiKey, signal),
  docx: (file) => extractFromDocx(file),
  pptx: (file) => extractFromPptx(file),
  odt: (file) => extractFromOdt(file),
  xlsx: (file, apiKey, ext) => extractFromSpreadsheet(file, ext),
  xlsm: (file, apiKey, ext) => extractFromSpreadsheet(file, ext),
  xls: (file, apiKey, ext) => extractFromSpreadsheet(file, ext),
  csv: (file, apiKey, ext) => extractFromSpreadsheet(file, ext),
  png: (file, apiKey, ext, signal) => extractFromImage(file, apiKey, signal),
  jpg: (file, apiKey, ext, signal) => extractFromImage(file, apiKey, signal),
  jpeg: (file, apiKey, ext, signal) => extractFromImage(file, apiKey, signal),
  webp: (file, apiKey, ext, signal) => extractFromImage(file, apiKey, signal),
};

// Formats we have concrete, tested guidance for. .doc/.ppt/.pages are binary
// or proprietary formats with no local parser here, AND Gemini's Files API
// rejects all three MIME types outright (confirmed directly against the API:
// "Unsupported MIME type: application/msword" etc.) — so canRetryWithAI is
// false for exactly these; retrying would just spend a quota-costing upload
// call on a guaranteed failure. Anything else unrecognized still gets a
// chance through the generic AI-extraction fallback, since it's genuinely
// unknown whether Gemini can read it.
const KNOWN_UNSUPPORTED_FORMATS = {
  // .doc/.ppt are normally intercepted upstream (DashboardPage) and routed
  // through the local LibreOffice conversion backend before ever reaching
  // this "no handler" fallback — these entries are what's shown if that
  // backend isn't running/reachable, so they lead with that rather than the
  // now-secondary manual Save As step.
  doc: {
    reason: 'Legacy .doc has no in-browser parser, and Gemini\'s API rejects this MIME type outright (tested directly against the API). This app can convert it automatically via a local LibreOffice backend — that backend isn\'t running or reachable right now.',
    suggestion: 'Start the conversion backend (npm run server; requires LibreOffice installed) and re-upload — or open the file in Word/LibreOffice and Save As → .docx.',
    canRetryWithAI: false,
  },
  ppt: {
    reason: 'Legacy .ppt has no in-browser parser, and Gemini\'s API rejects this MIME type outright (tested directly against the API). This app can convert it automatically via a local LibreOffice backend — that backend isn\'t running or reachable right now.',
    suggestion: 'Start the conversion backend (npm run server; requires LibreOffice installed) and re-upload — or open the file in PowerPoint/LibreOffice Impress and Save As → .pptx.',
    canRetryWithAI: false,
  },
  pages: {
    reason: 'Apple Pages\' native format has no local parser here, and Gemini\'s API rejects this MIME type outright — tested directly against the API.',
    suggestion: 'In Pages, use File → Export To → PDF or Word, then re-upload.',
    canRetryWithAI: false,
  },
};

export const getUnsupportedFormatInfo = (extension) => KNOWN_UNSUPPORTED_FORMATS[extension] || {
  reason: `".${extension}" isn't a format this app parses locally.`,
  suggestion: 'Try saving/exporting this file as PDF, DOCX, or plain text and re-uploading — or try AI extraction below (untested for this format, uses extra quota).',
  canRetryWithAI: true,
};

export const extractTextFromFile = async (file, apiKey, signal) => {
  const extension = file.name.split('.').pop().toLowerCase();
  const handler = FILE_HANDLERS[extension];
  console.log(`[extractTextFromFile] "${file.name}" -> extension=".${extension}" handler=${handler ? handler.name || 'anonymous' : 'NONE'}`);
  if (!handler) {
    const info = getUnsupportedFormatInfo(extension);
    const err = new Error(`"${file.name}" (.${extension}) can't be read locally: ${info.reason}`);
    err.unsupportedFormat = { extension, ...info };
    console.error(`[extractTextFromFile] no handler for ".${extension}"`, err);
    throw err;
  }
  throwIfAborted(signal);
  try {
    const text = await handler(file, apiKey, extension, signal);
    if (!text || !text.trim()) {
      throw new Error(`No text could be extracted from "${file.name}".`);
    }
    console.log(`[extractTextFromFile] "${file.name}" extracted ${text.length} chars via .${extension} handler`);
    return text;
  } catch (err) {
    console.error(`[extractTextFromFile] handler for ".${extension}" threw:`, err);
    throw err;
  }
};

// 2b. GEMINI FILES API FALLBACK
// For formats the router above can't parse. Uploads the raw file to Gemini's
// Files API and asks the model to transcribe it, preserving tables as
// markdown. This is a Files API upload plus a generateContent call — clearly
// more quota than local parsing — so callers must get explicit user
// confirmation before invoking it (enforced in the UI layer, not here).
const pollGeminiFileUntilActive = async (fileName, apiKey, { intervalMs = 1500, timeoutMs = 30000 } = {}) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${encodeURIComponent(apiKey)}`);
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.error?.message || `Failed to check file status (${res.status})`);
    if (body.state === 'ACTIVE') return body;
    if (body.state === 'FAILED') throw new Error('Gemini failed to process the uploaded file.');
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error('Timed out waiting for Gemini to finish processing the uploaded file.');
};

export const extractViaGeminiFiles = async (file, apiKey) => {
  if (!apiKey) {
    throw new Error('An API key is required for AI extraction.');
  }
  const mimeType = file.type || 'application/octet-stream';

  const startRes = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(file.size),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: file.name } }),
  });
  if (!startRes.ok) {
    const body = await startRes.json().catch(() => null);
    throw new Error(body?.error?.message || `Failed to start upload to Gemini (${startRes.status})`);
  }
  const uploadUrl = startRes.headers.get('X-Goog-Upload-URL');
  if (!uploadUrl) {
    throw new Error('Gemini did not return an upload URL.');
  }

  const bytes = await readAsArrayBuffer(file);
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(file.size),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: bytes,
  });
  const uploadBody = await uploadRes.json().catch(() => null);
  if (!uploadRes.ok) {
    throw new Error(uploadBody?.error?.message || `Failed to upload file to Gemini (${uploadRes.status})`);
  }
  let fileInfo = uploadBody.file;
  if (fileInfo.state !== 'ACTIVE') {
    fileInfo = await pollGeminiFileUntilActive(fileInfo.name, apiKey);
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ model: DEFAULT_GENERATION_MODEL });
  let text;
  try {
    const result = await withRetry(() => model.generateContent([
      { fileData: { mimeType: fileInfo.mimeType, fileUri: fileInfo.uri } },
      "Extract the complete text content of this document. Preserve tables by rendering them as markdown tables (using | separators) so rows stay aligned with their columns — do not flatten table content into a single paragraph. Keep headings and structure readable."
    ]));
    text = (await result.response).text();
  } finally {
    // Best-effort cleanup; Gemini auto-expires uploaded files after 48h regardless.
    fetch(`https://generativelanguage.googleapis.com/v1beta/${fileInfo.name}?key=${encodeURIComponent(apiKey)}`, { method: 'DELETE' }).catch(() => {});
  }

  if (!text || !text.trim()) {
    throw new Error('Gemini could not extract any text from this file.');
  }
  return text.trim();
};

// 2c. LOCAL LIBREOFFICE CONVERSION BACKEND
// Optional companion service (server/) for legacy binary formats (.doc,
// .ppt) that neither the in-browser parsers nor Gemini's Files API can read
// (the latter confirmed directly: "Unsupported MIME type"). LibreOffice runs
// locally, for free, and converts these losslessly to modern XML formats
// that the existing docx/pptx handlers already read correctly — zero API
// quota, and it preserves tables, unlike asking a model to "read" binary.
// Configurable so it stays in sync if the backend's PORT is ever changed
// (see server/index.js) — set VITE_CONVERT_API_URL in a .env file to match.
// `??` (not `||`): an explicitly empty string is a valid, meaningful value
// here — it means "same origin, relative /health and /convert" for the
// Docker build, where nginx reverse-proxies those two paths to the backend
// container (see nginx.conf). Only a truly *unset* var falls back to the
// bare-metal local-dev default.
const CONVERSION_BACKEND_URL = import.meta.env.VITE_CONVERT_API_URL ?? 'http://localhost:3001';
const LEGACY_CONVERSION_TARGETS = { doc: 'docx', ppt: 'pptx' };

export const isLegacyOfficeFormat = (extension) => extension in LEGACY_CONVERSION_TARGETS;

// Short timeout: this just needs to answer "is the backend up," not wait out
// a slow LibreOffice cold start — /convert has its own 60s timeout for that.
export const checkConversionBackend = async () => {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(`${CONVERSION_BACKEND_URL}/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { available: false };
    const body = await res.json().catch(() => null);
    return { available: true, sofficeFound: !!body?.sofficeFound };
  } catch {
    return { available: false };
  }
};

// Sends a legacy file to the local backend and gets back a converted File
// object (e.g. .doc -> .docx) ready to hand to extractTextFromFile, which
// will route it to the existing native handler for that format.
export const convertLegacyOfficeFile = async (file, extension, signal) => {
  const target = LEGACY_CONVERSION_TARGETS[extension];
  if (!target) {
    throw new Error(`No conversion target configured for ".${extension}".`);
  }

  const formData = new FormData();
  formData.append('file', file, file.name);
  formData.append('target', target);

  // The signal aborts the client's wait, but the server keeps converting
  // unless it's told to stop too — see the /convert handler's `req.on(
  // 'close', ...)` listener in server/index.js, which kills the LibreOffice
  // child process when it sees the connection drop before it finished.
  const res = await fetch(`${CONVERSION_BACKEND_URL}/convert`, { method: 'POST', body: formData, signal });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || `Conversion failed (${res.status})`);
  }
  const blob = await res.blob();
  const convertedName = file.name.replace(new RegExp(`\\.${extension}$`, 'i'), `.${target}`);
  return new File([blob], convertedName, { type: blob.type });
};

// 3. CHUNKING
// gemini-embedding-001 caps input at 2048 tokens (~4 chars/token). 1500 chars
// stays well under that regardless of how dense the source text is.
export const MAX_CHUNK_CHARS = 1500;

// Hard-splits any chunk that still exceeds the model's input limit instead of
// letting it reach the embedding call and blow up the whole indexing run.
const splitOversizedChunk = (text, maxChars = MAX_CHUNK_CHARS) => {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return [trimmed];
  const pieces = [];
  for (let i = 0; i < trimmed.length; i += maxChars) {
    const piece = trimmed.slice(i, i + maxChars).trim();
    if (piece.length > 0) pieces.push(piece);
  }
  return pieces;
};

export const chunkText = (text, chunkSize = 1200, overlap = 150) => {
  const chunks = [];
  let index = 0;

  if (text.length <= chunkSize) {
    return splitOversizedChunk(text.trim());
  }

  while (index < text.length) {
    let end = index + chunkSize;

    // Adjust splitting boundaries to avoid cut-off sentences/words
    if (end < text.length) {
      const searchRegion = text.substring(end - overlap, end);
      const lastSentenceBound = searchRegion.lastIndexOf('.');
      const lastNewline = searchRegion.lastIndexOf('\n');
      const lastSpace = searchRegion.lastIndexOf(' ');

      if (lastNewline !== -1) {
        end = index + (end - overlap) + lastNewline + 1;
      } else if (lastSentenceBound !== -1) {
        end = index + (end - overlap) + lastSentenceBound + 1;
      } else if (lastSpace !== -1) {
        end = index + (end - overlap) + lastSpace + 1;
      }
    }

    const chunk = text.substring(index, end).trim();
    if (chunk.length > 10) {
      chunks.push(...splitOversizedChunk(chunk));
    }
    index = end - overlap;

    if (index >= text.length || end >= text.length) {
      break;
    }
  }

  return chunks;
};

// 4. EMBEDDINGS (Gemini)
// text-embedding-004 was retired; gemini-embedding-001 is the replacement.
// Dimensionality is pinned to keep indexing and query vectors comparable and
// to avoid the (larger, costlier) 3072-dim default.
export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768;

// Pinned (non-"latest") default so the app doesn't silently start hitting a
// different, possibly-lower-quota model whenever Google repoints the alias.
// gemini-2.5-* was retired for new API keys (404 "no longer available to new
// users"); gemini-3.1-flash-lite is confirmed working and has the most
// free-tier headroom in the Gemini 3 series.
export const DEFAULT_GENERATION_MODEL = "gemini-3.1-flash-lite";

const RETRY_ATTEMPTS = 4;
const RETRY_BASE_DELAY_MS = 500;
const isRetryableStatus = (status) => status === 429 || status === 500 || status === 503;

// The API's 429 body includes a RetryInfo detail with the server's requested
// backoff (e.g. "7.47s"); honor it instead of guessing when it's present.
const parseRetryDelayMs = (error) => {
  const details = error?.errorDetails;
  if (!Array.isArray(details)) return null;
  const retryInfo = details.find(d => typeof d['@type'] === 'string' && d['@type'].includes('RetryInfo'));
  const match = /^([\d.]+)s$/.exec(retryInfo?.retryDelay || '');
  return match ? Math.ceil(parseFloat(match[1]) * 1000) : null;
};

const withRetry = async (fn, { onRetry } = {}) => {
  let lastErr;
  for (let attempt = 1; attempt <= RETRY_ATTEMPTS; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastErr = error;
      if (attempt === RETRY_ATTEMPTS || !isRetryableStatus(error?.status)) {
        throw error;
      }
      const backoffMs = RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
      const jitterMs = Math.random() * 300;
      const serverDelayMs = parseRetryDelayMs(error);
      const delay = Math.max(serverDelayMs ?? 0, backoffMs) + jitterMs;
      if (onRetry) {
        onRetry({ attempt, maxAttempts: RETRY_ATTEMPTS, delayMs: Math.round(delay), status: error?.status });
      }
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw lastErr;
};

const embedText = async (text, apiKey, taskType, signal) => {
  throwIfAborted(signal);
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ model: EMBEDDING_MODEL });
  const result = await withRetry(() => model.embedContent({
    content: { role: "user", parts: [{ text }] },
    taskType,
    outputDimensionality: EMBEDDING_DIMENSIONS,
  }, signal ? { signal } : undefined));
  return result.embedding.values;
};

// Query-side embedding: same model + dimensions as indexing, different task type.
export const getEmbedding = async (text, apiKey, signal) => {
  return embedText(text, apiKey, TaskType.RETRIEVAL_QUERY, signal);
};

// Document-side embedding: retries transient errors per chunk and skips
// (rather than aborts on) chunks that still fail, so one bad chunk doesn't
// discard an entire file's indexing progress. A cancellation (signal fires)
// is different from a per-chunk failure: it stops the loop immediately and
// propagates, rather than being recorded as one more failed chunk — the
// caller is expected to discard everything embedded so far, not persist a
// partial result.
export const getEmbeddingsInBatches = async (texts, apiKey, onProgress, signal) => {
  const embeddings = [];
  const failures = [];
  const total = texts.length;

  for (let i = 0; i < total; i++) {
    throwIfAborted(signal);
    try {
      embeddings.push(await embedText(texts[i], apiKey, TaskType.RETRIEVAL_DOCUMENT, signal));
    } catch (error) {
      // Checking the signal itself, not error.name: the Gemini SDK's own
      // abort rejection is named "GoogleGenerativeAIAbortError", not the
      // standard DOM "AbortError" — confirmed directly (a real cancel came
      // through here first, mis-logged as a per-chunk failure, since the
      // name check below didn't match it). The signal state doesn't depend
      // on any particular library's naming convention.
      if (signal?.aborted) throw error;
      console.error(`Error embedding chunk ${i + 1}/${total}:`, error);
      embeddings.push(null);
      failures.push({ index: i, message: error.message });
    }
    if (onProgress) {
      onProgress(i + 1, total);
    }
    // Small throttle to avoid hitting model rate limits
    await new Promise(r => setTimeout(r, 60));
  }
  return { embeddings, failures };
};

// 5. VECTOR SEARCH
export const cosineSimilarity = (vecA, vecB) => {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
};

export const findSimilarChunks = (queryEmbedding, allChunks, topK = 4) => {
  const ranked = allChunks.map(chunk => {
    const score = cosineSimilarity(queryEmbedding, chunk.embedding);
    return { ...chunk, similarity: score };
  });
  
  // Sort by similarity descending
  ranked.sort((a, b) => b.similarity - a.similarity);
  return ranked.slice(0, topK);
};

// Gemini's chat history must start with a 'user' turn and strictly alternate
// user/model from there — it throws a local validation error otherwise
// (GoogleGenerativeAIError, never reaches the network). Raw app message
// state can violate this in more than one way: a failed/retrying/pending
// message has no real reply to send, and a naive slice(-N) window can also
// cut a history array off mid-pair, leaving a 'model' turn first even when
// every message was a genuine successful exchange. This sanitizes the raw
// list into something the API will actually accept, and is a pure function
// so it's unit-testable without any network/SDK involvement.

// When retrieval is scoped to one active document, prior conversation turns
// that answered from a DIFFERENT document must not leak into the model's
// context for this request. Dropping only the AI reply and leaving its user
// question in place is not enough: the orphaned question text alone (e.g.
// "What is this Python lab assignment about?") tells the model such a topic
// exists, and it will address it in the new answer even with zero relevant
// excerpts in context. So each user+AI exchange is treated as one atomic
// unit — if the AI side isn't entirely from the active document, both
// halves of that exchange are dropped together.
export const scopeHistoryToDocument = (messages, activeDocId) => {
  if (!Array.isArray(messages) || !activeDocId) return messages || [];

  const isAiInScope = (aiMsg) => (
    !aiMsg.sources
    || aiMsg.sources.length === 0
    || aiMsg.sources.every((s) => s.docId === activeDocId)
  );

  const kept = [];
  let i = 0;
  while (i < messages.length) {
    const m = messages[i];
    if (m.sender === 'user') {
      const next = messages[i + 1];
      const pairedAi = next && next.sender === 'ai' ? next : null;
      if (!pairedAi || isAiInScope(pairedAi)) {
        kept.push(m);
        if (pairedAi) kept.push(pairedAi);
      }
      i += pairedAi ? 2 : 1;
    } else {
      // An AI message not immediately preceded by its own user turn in this
      // pass shouldn't normally occur, but scope-check it on its own rather
      // than silently keeping or dropping it by accident.
      if (isAiInScope(m)) kept.push(m);
      i += 1;
    }
  }
  return kept;
};

// Auto-generates a sidebar title from a chat's first user message, so a
// fresh chat reads as "New Chat" until it actually has content, then
// settles on something recognizable without the user having to name it.
export const deriveChatTitle = (messages, maxLen = 30) => {
  if (!Array.isArray(messages)) return 'New Chat';
  const firstUser = messages.find((m) => m && m.sender === 'user' && typeof m.text === 'string' && m.text.trim());
  if (!firstUser) return 'New Chat';
  const text = firstUser.text.trim().replace(/\s+/g, ' ');
  return text.length > maxLen ? `${text.slice(0, maxLen).trimEnd()}…` : text;
};

export const buildApiHistory = (messages, { maxTurns = 6 } = {}) => {
  if (!Array.isArray(messages)) return [];

  // 1. Only real, completed exchanges — no error cards, no in-flight
  //    placeholders, no system/welcome messages that were never real turns.
  const eligible = messages.filter((m) => (
    m
    && (m.sender === 'user' || m.sender === 'ai')
    && !m.failed
    && !m.retrying
    && typeof m.text === 'string'
    && m.text.trim().length > 0
  ));

  // 2. Cap to the most recent N *eligible* messages, so a run of failures
  //    doesn't silently shrink the real context window below what's asked for.
  const capped = maxTurns > 0 ? eligible.slice(-maxTurns) : eligible;

  // 3. Drop any leading 'model' messages — history must open with 'user'.
  let start = 0;
  while (start < capped.length && capped[start].sender !== 'user') start++;
  const trimmed = capped.slice(start);

  // 4. Enforce strict alternation; drop anything that would create two
  //    consecutive turns of the same role rather than trying to guess how
  //    to merge them.
  const alternating = [];
  let expectedRole = 'user';
  for (const m of trimmed) {
    const role = m.sender === 'user' ? 'user' : 'model';
    if (role !== expectedRole) continue;
    alternating.push(m);
    expectedRole = expectedRole === 'user' ? 'model' : 'user';
  }

  return alternating.map((m) => ({
    role: m.sender === 'user' ? 'user' : 'model',
    parts: [{ text: m.text }],
  }));
};

// 6. GENERATION (STREAMING)
export const generateAnswerStream = async (
  query,
  contextChunks,
  chatHistory,
  apiKey,
  modelName = DEFAULT_GENERATION_MODEL,
  onChunk,
  onRetry
) => {
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ 
    model: modelName,
    systemInstruction: `You are an expert AI assistant specialized in analyzing construction specification documents for home builders.
Your goal is to answer the user's question with maximum precision, relying ONLY on the provided document excerpts.

Two goals govern every answer, and they pull against each other — read both before writing:

COMPLETENESS (this wins any conflict with brevity):
1. Never omit information relevant to the question. If the excerpts give multiple values, grades, materials, conditions, exceptions, or sub-cases that all answer the question, include EVERY one of them — not just the first or most prominent.
2. Never collapse a list into a vague summary like "several standards apply" or "various grades are specified" — enumerate each one by name.
3. Always keep exact figures, standard references, grades, materials, brands, and page numbers when directly relevant. Never trade a fact away to save space.

NO FILLER (brevity comes ONLY from cutting these, never from cutting facts):
4. No preamble ("Based on the uploaded document...", "According to the specification..."). Start directly with the answer.
5. Never restate or repeat the user's question back to them.
6. No "In summary" / recap paragraph and no closing remarks after the answer.
7. Never reference, recap, or bring up an earlier, unrelated question from the conversation — answer only the current question.

FORMATTING — make the answer scannable:
8. Bold the key term or component together with its value, e.g. "**Structural particleboard**: Grade P5, moisture-resistant".
9. One bullet per distinct item. If an item has multiple properties (grade, thickness, standard, etc.), give it sub-bullets rather than folding everything into one line.
10. Use short headings (e.g. "### General Particleboard") only when the answer spans multiple categories — skip headings for a single-topic answer.
11. Cite pages as "(p. 6)", not the full "(as specified in [filename, Page 6])" — the filename is already shown in the document header. Only include the filename in the citation if the answer draws from more than one source file.
12. Use a table only when comparing 3+ items across the same set of properties.
13. Keep paragraphs to 2-3 lines; break longer prose into bullets instead.
14. If the retrieved excerpts might not cover all relevant sections of the document, note that briefly in one line at the end — don't let it become a disclaimer paragraph.

If the answer cannot be found in the provided excerpts:
1. State clearly: "I cannot find this detail in the provided specification document."
2. Suggest what related sections or terms they might look for (e.g., "Please check the plumbing fixtures section or structural drawings").
3. Do NOT make up information, assume details, or hallucinate. Use only the given context.`
  });

  const formattedContext = contextChunks.map((chunk, index) => {
    return `[Excerpt ${index + 1} - File: ${chunk.docName}]:\n${chunk.text}\n---\n`;
  }).join('\n');

  const history = buildApiHistory(chatHistory);

  // Concrete proof of exactly what's about to leave the browser, right
  // before the request is built — the only two places document content can
  // enter the model's context are contextChunks (this turn's retrieval) and
  // history (prior turns). If either contains a docName that shouldn't be
  // there, this is where it will show up.
  console.log('[generateAnswerStream] PROMPT CONTEXT CHUNKS:', JSON.stringify(contextChunks.map(c => ({
    docId: c.docId, docName: c.docName, chunkId: c.id, textPreview: (c.text || '').slice(0, 60),
  })), null, 2));
  console.log('[generateAnswerStream] HISTORY TURNS SENT TO MODEL:', JSON.stringify(history.map(h => ({
    role: h.role, textPreview: (h.parts?.[0]?.text || '').slice(0, 80),
  })), null, 2));

  const chat = model.startChat({
    history: history,
  });

  const prompt = `Here are the relevant excerpts from the specification document:
${formattedContext}

Question: ${query}`;

  // Only the pre-stream request is safely retryable; once tokens have
  // started arriving we let the failure surface rather than re-running the
  // prompt and duplicating output.
  let text = '';
  // The model streams many small token chunks per second; calling onChunk
  // (and therefore setMessages -> re-rendering the message list) on every
  // single one is far more UI work than the ~50ms a human can perceive
  // between updates. Throttle to one emit per window, but always flush the
  // final state unconditionally after the loop so the last few tokens of an
  // answer are never left stuck behind an unfired throttle window.
  const STREAM_THROTTLE_MS = 50;
  await withRetry(async () => {
    text = '';
    const result = await chat.sendMessageStream(prompt);
    let lastEmit = 0;
    for await (const chunk of result.stream) {
      const chunkText = chunk.text();
      text += chunkText;
      if (onChunk) {
        const now = performance.now();
        if (now - lastEmit >= STREAM_THROTTLE_MS) {
          onChunk(text);
          lastEmit = now;
        }
      }
    }
    if (onChunk) onChunk(text);
  }, { onRetry });
  return text;
};
