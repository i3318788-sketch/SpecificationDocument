// Local conversion backend for SpecBot AI.
//
// The browser can't run LibreOffice itself, and legacy binary Office formats
// (.doc, .ppt) have no reliable JS parser and aren't accepted by Gemini's
// Files API (confirmed: it rejects those MIME types outright). LibreOffice,
// running headless on the same machine, can open them losslessly and export
// modern XML formats (.docx, .pptx) that the app's existing mammoth/jszip
// handlers already read correctly.
//
// This server is intentionally separate from the Vite frontend: it needs a
// real filesystem, a child process, and multer — none of which belong in a
// browser bundle.

const express = require('express');
const multer = require('multer');
const { execFile } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3001;
const CONVERT_TIMEOUT_MS = 60_000;

// A hung/runaway conversion should never block the server itself; the
// per-request timeout below handles that. This is just for locating the
// binary across common install locations without requiring PATH setup.
const CANDIDATE_SOFFICE_PATHS = [
  process.env.LIBREOFFICE_PATH,
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  '/usr/bin/soffice',
  '/usr/bin/libreoffice',
  'soffice', // last resort: rely on PATH
].filter(Boolean);

const LIBREOFFICE_DOWNLOAD_URL = 'https://www.libreoffice.org/download/download/';

// Absolute-path candidates can be checked with a plain stat; the bare
// "soffice" fallback can't be verified without invoking it, so it's only
// reported as "found" once a real conversion has actually succeeded with it.
function resolveSofficePath() {
  for (const candidate of CANDIDATE_SOFFICE_PATHS) {
    if (path.isAbsolute(candidate) && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return CANDIDATE_SOFFICE_PATHS.includes('soffice') ? 'soffice' : null;
}

const app = express();

// Local-only tool — a permissive CORS policy here just means the Vite dev
// server (a different origin/port) can call it, not that this is exposed
// to the internet.
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/health', (req, res) => {
  const sofficePath = resolveSofficePath();
  res.json({
    ok: true,
    sofficeFound: !!sofficePath,
    sofficePath: sofficePath || null,
    downloadUrl: sofficePath ? undefined : LIBREOFFICE_DOWNLOAD_URL,
  });
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

const CONVERT_TARGETS = new Set(['docx', 'pptx']);

app.post('/convert', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded (expected a multipart field named "file").' });
  }
  const target = CONVERT_TARGETS.has(req.body.target) ? req.body.target : 'docx';

  const sofficePath = resolveSofficePath();
  if (!sofficePath) {
    return res.status(500).json({
      error: `LibreOffice isn't installed (or couldn't be found). Install it from ${LIBREOFFICE_DOWNLOAD_URL}, then restart this server. If it's installed somewhere unusual, set the LIBREOFFICE_PATH environment variable to the soffice executable.`,
    });
  }

  // A unique per-request directory rather than uuid-prefixed filenames in a
  // shared temp dir — simpler to reason about and to fully clean up (one
  // rm -rf covers both the input and output files) and immune to two
  // concurrent uploads racing on the same names.
  const workDir = path.join(os.tmpdir(), `specbot-convert-${crypto.randomUUID()}`);
  const originalExt = path.extname(req.file.originalname) || '';
  const inputPath = path.join(workDir, `input${originalExt}`);

  // The frontend aborts its fetch on cancel (see convertLegacyOfficeFile),
  // which closes this connection — but without this listener, LibreOffice
  // would keep converting in the background to no purpose: 'close' fires
  // for a normal completed response too, so writableEnded is the signal
  // that distinguishes "client actually disconnected early" from that.
  let child = null;
  let clientAborted = false;
  const onClientClose = () => {
    if (!res.writableEnded) {
      clientAborted = true;
      if (child) child.kill('SIGTERM');
    }
  };
  // res.on('close'), not req.on('close'): the request stream's own 'close'
  // fires as soon as multer finishes reading the body — almost immediately,
  // on every request, cancelled or not (confirmed directly: it fired on a
  // request that was never cancelled at all, which would have killed a
  // just-spawned real conversion on every single upload). The response
  // stream's 'close' only fires when the underlying connection ends, which
  // — checked against writableEnded — correctly distinguishes "finished
  // normally" from "client actually disconnected before the response was sent."
  res.on('close', onClientClose);

  try {
    await fsp.mkdir(workDir, { recursive: true });
    await fsp.writeFile(inputPath, req.file.buffer);

    await new Promise((resolve, reject) => {
      child = execFile(
        sofficePath,
        ['--headless', '--convert-to', target, '--outdir', workDir, inputPath],
        { timeout: CONVERT_TIMEOUT_MS },
        (error, stdout, stderr) => {
          if (error) {
            if (clientAborted) {
              return reject(Object.assign(new Error('Conversion cancelled by client.'), { code: 'CANCELLED' }));
            }
            if (error.killed || error.signal) {
              return reject(Object.assign(new Error(`Conversion timed out after ${CONVERT_TIMEOUT_MS / 1000}s.`), { code: 'TIMEOUT' }));
            }
            if (error.code === 'ENOENT') {
              return reject(Object.assign(new Error(`LibreOffice binary not found at "${sofficePath}". Install it from ${LIBREOFFICE_DOWNLOAD_URL}.`), { code: 'ENOENT' }));
            }
            return reject(Object.assign(new Error(`LibreOffice conversion failed: ${stderr || stdout || error.message}`), { code: 'CONVERT_FAILED' }));
          }
          resolve();
        }
      );
    });

    const outputPath = path.join(workDir, `input.${target}`);
    if (!fs.existsSync(outputPath)) {
      throw Object.assign(new Error('LibreOffice reported success but produced no output file — the source file may be corrupted or password-protected.'), { code: 'NO_OUTPUT' });
    }

    const converted = await fsp.readFile(outputPath);
    const mimeType = target === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

    res.set('Content-Type', mimeType);
    res.set('X-Converted-Filename', path.basename(req.file.originalname, originalExt) + `.${target}`);
    res.send(converted);
  } catch (err) {
    console.error('[convert] failed:', err);
    // The client is already gone if it aborted — writing a response here
    // would just throw ERR_STREAM_WRITE_AFTER_END.
    if (!clientAborted && !res.headersSent) {
      const status = err.code === 'TIMEOUT' ? 504 : 500;
      res.status(status).json({ error: err.message, code: err.code || 'UNKNOWN' });
    }
  } finally {
    res.off('close', onClientClose);
    // Best-effort cleanup of both the input and any output file, regardless
    // of success, failure, or cancellation above.
    fsp.rm(workDir, { recursive: true, force: true }).catch((e) => {
      console.error('[convert] cleanup failed:', e);
    });
  }
});

const server = app.listen(PORT, () => {
  const sofficePath = resolveSofficePath();
  console.log(`SpecBot conversion server listening on http://localhost:${PORT}`);
  console.log(sofficePath
    ? `LibreOffice found at: ${sofficePath}`
    : `WARNING: LibreOffice not found. Install it from ${LIBREOFFICE_DOWNLOAD_URL} or set LIBREOFFICE_PATH.`);
});

// Without this handler, a taken port surfaces as an unhandled 'error' event
// and a raw stack trace — this turns it into a message someone can actually
// act on, and exits cleanly instead of leaving a half-started process.
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use — another instance is likely running. Close it or set PORT=${Number(PORT) + 1} (or any other free port) and try again.`);
    process.exit(1);
  }
  console.error('Server failed to start:', err);
  process.exit(1);
});
