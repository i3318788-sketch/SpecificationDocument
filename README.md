# SpecBot AI

A RAG (retrieval-augmented generation) chatbot for analyzing construction specification documents. Upload spec packages in whatever format you actually receive them in, and ask questions across the whole set — answers cite the exact source passages.

## Running it

```bash
npm install
npm run dev
```

`npm install` also installs the local conversion server's dependencies (via a `postinstall` hook). `npm run dev` starts **both** the Vite frontend (`http://localhost:5173`) and the local conversion backend (`http://localhost:3001`) together, using `concurrently`.

To run them separately (e.g. for debugging one in isolation):

```bash
npm run dev:frontend   # Vite only, port 5173
npm run dev:server     # conversion backend only, port 3001
```

You'll need a free Gemini API key from [aistudio.google.com](https://aistudio.google.com/apikey) — paste it into the app's Settings panel (API Key section) on first run. No API key is stored in source; it lives only in your browser's `localStorage`.

## Running it with Docker

This is the easiest way to get `.doc`/`.ppt` conversion working without installing LibreOffice yourself — it's baked into the backend image, so there's nothing to set up on the host beyond Docker itself.

```bash
docker compose up --build
```

- App: [http://localhost:8080](http://localhost:8080)
- Conversion backend: [http://localhost:3001](http://localhost:3001) (the frontend also reaches it internally through nginx — see below)

Same Gemini API key story as bare-metal: you paste it into Settings after the app loads, it lives in your browser's `localStorage`, and it is **not** baked into either image — there's nothing secret in either Dockerfile or in `docker-compose.yml` to begin with, since the key is never a build-time or server-side value at all.

**Verify LibreOffice made it into the image:**

```bash
curl http://localhost:3001/health
# {"ok":true,"sofficeFound":true,"sofficePath":"soffice"}
```

Then upload a real `.doc` or `.ppt` file in the app and confirm it indexes — that exercises the actual `soffice --headless --convert-to` path inside the container, not just the health check.

**Day-to-day development:** `docker compose up` (no `--build` needed after the first time) automatically picks up `docker-compose.override.yml`, which swaps both services for live-reloading dev servers with your source bind-mounted in — edit code on the host, see it reflected without rebuilding an image:

- Frontend dev server (Vite, HMR): [http://localhost:5173](http://localhost:5173)
- Backend: restarts itself on file changes via `nodemon --legacy-watch`

Both use polling-based watchers (`CHOKIDAR_USEPOLLING=true` for Vite, `--legacy-watch` for nodemon) rather than each tool's default. This isn't stylistic — confirmed directly that the default (inotify-based) watchers never fire for Docker Desktop's Windows bind mounts: the file change reaches the container fine, but nothing reacts to it. Polling works regardless of host OS.

To run the real production images instead (e.g. to sanity-check what actually ships before a deploy), explicitly ignore the override:

```bash
docker compose -f docker-compose.yml up --build
```

**How the frontend reaches the backend:** the browser never talks to the backend directly. `VITE_CONVERT_API_URL` is baked into the frontend's JS at *build* time (Vite inlines `import.meta.env.VITE_*`), so it can't be a Docker-network address like `http://backend:3001` — the browser runs on your machine, not inside the Compose network, and can't resolve that hostname. Instead, the production frontend image builds with `VITE_CONVERT_API_URL=""` (same-origin, relative `/health` and `/convert`), and nginx (`nginx.conf`) reverse-proxies those two paths to the `backend` service by name over the Docker network. If you ever split the two services across different hosts, override `VITE_CONVERT_API_URL` at build time (`docker compose build --build-arg VITE_CONVERT_API_URL=https://your-backend-host`) to point at wherever the backend actually is.

## Supported file formats

| Format | How it's read | Needs the local backend? |
|---|---|---|
| PDF (digital text) | pdf.js, in-browser | No |
| PDF (scanned) | pdf.js renders pages → Gemini OCR | No (uses API quota) |
| DOCX | mammoth (table-aware), in-browser | No |
| **DOC** (Word 97-2003) | **LibreOffice → converts to DOCX → mammoth** | **Yes** |
| PPTX | jszip, in-browser | No |
| **PPT** (PowerPoint 97-2003) | **LibreOffice → converts to PPTX → jszip** | **Yes** |
| ODT | jszip, in-browser | No |
| XLSX, XLSM, XLS, CSV | SheetJS, in-browser | No |
| TXT, MD, RTF, JSON, HTML | in-browser | No |
| JPG, PNG, WEBP (images) | Gemini vision OCR | No (uses API quota) |

Legacy `.doc`/`.ppt` are true binary formats with no reliable in-browser parser, and Gemini's Files API rejects those MIME types outright (verified directly against the API — not assumed). The local conversion backend below handles them for free, losslessly, with zero API quota, and — critically — preserves tables (values stay attached to their row/column labels, not flattened into a blob).

If the conversion backend isn't running when you upload a `.doc`/`.ppt` file, the app tells you clearly and shows you how to start it — it never fails silently.

Apple `.pages` files have no working path at all currently: LibreOffice can't open Apple's proprietary format either, and Gemini rejects that MIME type too. Export to PDF or Word from Pages first.

## Setting up the conversion backend (for .doc / .ppt)

> Running with Docker (above)? Skip this whole section — LibreOffice is already installed inside the backend image, and `docker compose up` starts everything together. This section is only for running the backend directly on your machine.

The backend (`server/`) shells out to a local LibreOffice install to convert legacy binary Office files to modern XML formats. It runs entirely on your machine — no files are ever sent anywhere for this step.

### Install LibreOffice

**Windows:**
1. Download the installer from [libreoffice.org/download](https://www.libreoffice.org/download/download/).
2. Run it (default install location is fine: `C:\Program Files\LibreOffice\`).
3. No further setup needed — the server looks for LibreOffice in the standard install location automatically.

If you installed it somewhere non-standard, set an environment variable before starting the server:

```bash
set LIBREOFFICE_PATH=D:\Apps\LibreOffice\program\soffice.exe
```

**macOS:** `brew install --cask libreoffice` (or download from the site above). The server checks `/Applications/LibreOffice.app/Contents/MacOS/soffice` automatically.

**Linux:** `sudo apt install libreoffice` (or your distro's equivalent). The server checks `/usr/bin/soffice` and `/usr/bin/libreoffice` automatically.

### Verify it's working

With the server running (`npm run dev` or `npm run dev:server`), visit `http://localhost:3001/health` — you should see:

```json
{"ok":true,"sofficeFound":true,"sofficePath":"..."}
```

If `sofficeFound` is `false`, LibreOffice wasn't found at any of the checked locations — install it or set `LIBREOFFICE_PATH`.

To check the conversion backend from the app itself, just try uploading a `.doc` file: if the backend isn't reachable, the app's Upload Issues panel will say so directly and tell you how to start it.

### Changing the backend's port

If port 3001 is already taken, the server exits immediately with a clear message instead of hanging — set a different port and restart:

```bash
PORT=3002 npm run dev:server
```

The frontend needs to know about the change too. Copy `.env.example` to `.env` and set:

```
VITE_CONVERT_API_URL=http://localhost:3002
```

(Restart `npm run dev` after editing `.env` — Vite only reads it at startup.)

## Multiple files, one session

You can select multiple files at once in the upload picker — they're indexed sequentially into the same session, so you can ask questions across an entire spec package. One bad file never aborts the rest of the batch; failures show up individually with a reason and a suggested fix.

## Development notes

- Frontend: React + Vite, no backend required for most formats — indexing and chat run entirely client-side against the Gemini API.
- `server/`: a minimal Express + multer service, only needed for `.doc`/`.ppt` conversion. It's not part of the Vite build and has its own `package.json`.
- Vector storage: browser IndexedDB (per-browser, not synced anywhere).
- `Dockerfile` (frontend, multi-stage: `base` → `build` → nginx), `server/Dockerfile` (multi-stage: `base` with LibreOffice → `deps-dev` / `prod`), `docker-compose.yml` (production), `docker-compose.override.yml` (dev hot-reload, auto-applied), `nginx.conf` (serves the SPA, reverse-proxies `/convert` and `/health` to the backend).
- `nodemon` is a `server/` devDependency, used only by the dev override's `deps-dev` build stage — it's never installed in the production backend image (`npm ci --omit=dev`).
