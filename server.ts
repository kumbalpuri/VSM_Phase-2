import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { ValueStreamMap } from './src/types/vsm.ts';
import {
  exportMapsToExcelBytes,
  parseExcelWorkbook,
} from './src/services/excelDatabase.ts';
import { ensureProjectTrackingNumbers } from './src/utils/vsmMath.ts';

const PORT = Number(process.env.PORT) || 3000;
const EXCEL_DIR = path.resolve(process.cwd(), 'Excel');
const ATTACHMENTS_DIR = path.resolve(EXCEL_DIR, 'Kaizen_Presentations');
const EXCEL_FILE_NAME = 'VSM_Database.xlsx';
const EXCEL_RELATIVE_PATH = `Excel/${EXCEL_FILE_NAME}`;
const EXCEL_FILE_PATH = path.join(EXCEL_DIR, EXCEL_FILE_NAME);
const EXCEL_TEMP_PATH = path.join(EXCEL_DIR, `.${EXCEL_FILE_NAME}.tmp`);
const EXCEL_BACKUP_PATH = path.join(EXCEL_DIR, `.${EXCEL_FILE_NAME}.bak`);
const REVIEW_HISTORY_PATH = path.join(EXCEL_DIR, 'VSM_Review_History.json');
const REVIEW_HISTORY_TEMP_PATH = path.join(EXCEL_DIR, '.VSM_Review_History.json.tmp');

// Legacy pre-seeded demo IDs that must never persist or be re-injected by stale browser tabs
const LEGACY_DUMMY_MAP_IDS = new Set([
  'vsm-dynamic-current',
  'vsm-dynamic-future',
  'vsm-aerotech-current',
  'vsm-aerotech-future',
  'vsm-aeroparts-current',
  'vsm-aeroparts-future',
]);

const ALLOWED_ATTACHMENT_EXTS = new Set([
  '.ppt',
  '.pptx',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.key',
  '.odp',
  '.png',
  '.jpg',
  '.jpeg',
]);
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MB

// Serialize concurrent writes so rapid edits never collide on disk
let writeQueue: Promise<unknown> = Promise.resolve();

function ensureExcelDirectory(): void {
  if (!fs.existsSync(EXCEL_DIR)) {
    fs.mkdirSync(EXCEL_DIR, { recursive: true });
  }
}

function ensureAttachmentsDirectory(): void {
  ensureExcelDirectory();
  if (!fs.existsSync(ATTACHMENTS_DIR)) {
    fs.mkdirSync(ATTACHMENTS_DIR, { recursive: true });
  }
}

function sanitizeAttachmentFileName(rawName: string): {
  cleanOriginal: string;
  storedName: string;
  ext: string;
} | null {
  const base = path.basename(rawName || '').trim();
  if (!base || base.includes('..') || base.includes('/') || base.includes('\\')) {
    return null;
  }
  const ext = path.extname(base).toLowerCase();
  if (!ALLOWED_ATTACHMENT_EXTS.has(ext)) {
    return null;
  }
  const stem = path
    .basename(base, ext)
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80) || 'kaizen_presentation';
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const storedName = `${stem}_${uniqueSuffix}${ext}`;
  const cleanOriginal = `${stem}${ext}`;
  return { cleanOriginal, storedName, ext };
}

function resolveConfinedAttachmentPath(fileName: string): string | null {
  if (!fileName || fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
    return null;
  }
  const safeBase = path.basename(fileName);
  if (safeBase !== fileName || !/^[a-zA-Z0-9._-]+$/.test(safeBase)) {
    return null;
  }
  const resolved = path.resolve(ATTACHMENTS_DIR, safeBase);
  if (!resolved.startsWith(ATTACHMENTS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function writeExcelBytesAtomic(bytes: Uint8Array): void {
  ensureExcelDirectory();
  // Keep a rolling backup of the previous valid workbook before replacing
  try {
    if (fs.existsSync(EXCEL_FILE_PATH) && fs.statSync(EXCEL_FILE_PATH).size > 0) {
      fs.copyFileSync(EXCEL_FILE_PATH, EXCEL_BACKUP_PATH);
    }
  } catch {
    // Non-fatal backup failure
  }

  try {
    fs.writeFileSync(EXCEL_TEMP_PATH, bytes);
    fs.renameSync(EXCEL_TEMP_PATH, EXCEL_FILE_PATH);
  } catch (renameErr: unknown) {
    // Cleanup temp file if present
    try {
      if (fs.existsSync(EXCEL_TEMP_PATH)) fs.unlinkSync(EXCEL_TEMP_PATH);
    } catch {
      // ignore cleanup error
    }
    const code = (renameErr as NodeJS.ErrnoException)?.code;
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      throw renameErr;
    }
    // Fallback direct write (for filesystems where cross-rename is restricted)
    fs.writeFileSync(EXCEL_FILE_PATH, bytes);
  }
}

interface ReviewHistorySidecarEntry {
  revisionNumber?: number;
  reviewHistory?: ValueStreamMap['reviewHistory'];
}

function readReviewHistorySidecar(): Record<string, ReviewHistorySidecarEntry> {
  try {
    if (!fs.existsSync(REVIEW_HISTORY_PATH)) {
      return {};
    }
    const raw = fs.readFileSync(REVIEW_HISTORY_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, ReviewHistorySidecarEntry>;
    }
  } catch {
    // Non-fatal sidecar read failure
  }
  return {};
}

function writeReviewHistorySidecar(maps: ValueStreamMap[]): void {
  ensureExcelDirectory();
  const sidecar: Record<string, ReviewHistorySidecarEntry> = {};
  for (const m of maps) {
    if (
      (typeof m.revisionNumber === 'number' && m.revisionNumber > 1) ||
      (Array.isArray(m.reviewHistory) && m.reviewHistory.length > 0)
    ) {
      sidecar[m.id] = {
        revisionNumber: m.revisionNumber,
        reviewHistory: m.reviewHistory,
      };
    }
  }
  const serialized = JSON.stringify(sidecar, null, 2);
  try {
    fs.writeFileSync(REVIEW_HISTORY_TEMP_PATH, serialized, 'utf-8');
    fs.renameSync(REVIEW_HISTORY_TEMP_PATH, REVIEW_HISTORY_PATH);
  } catch {
    try {
      if (fs.existsSync(REVIEW_HISTORY_TEMP_PATH)) fs.unlinkSync(REVIEW_HISTORY_TEMP_PATH);
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(REVIEW_HISTORY_PATH, serialized, 'utf-8');
  }
}

/**
 * Ensures Excel/VSM_Database.xlsx exists on startup as a clean-slate workbook
 * (0 dummy projects) without ever overwriting an existing user database.
 */
function ensureExcelDatabaseExists(): void {
  ensureExcelDirectory();
  if (!fs.existsSync(EXCEL_FILE_PATH)) {
    const emptyBytes = exportMapsToExcelBytes([]);
    writeExcelBytesAtomic(emptyBytes);
    console.log(`[Excel DB] Created clean-slate database at ${EXCEL_FILE_PATH}`);
  } else {
    console.log(`[Excel DB] Using existing database at ${EXCEL_FILE_PATH}`);
  }
}

function getExcelFileMeta() {
  const stat = fs.statSync(EXCEL_FILE_PATH);
  return {
    relativePath: EXCEL_RELATIVE_PATH,
    filePath: EXCEL_FILE_PATH,
    fileName: EXCEL_FILE_NAME,
    folderName: 'Excel',
    lastModified: stat.mtime.toISOString(),
    fileSizeBytes: stat.size,
  };
}

function readExcelDatabaseFromDisk() {
  ensureExcelDatabaseExists();
  const fileBuffer = fs.readFileSync(EXCEL_FILE_PATH);
  const arrayBuffer = fileBuffer.buffer.slice(
    fileBuffer.byteOffset,
    fileBuffer.byteOffset + fileBuffer.byteLength
  );
  const parsed = parseExcelWorkbook(arrayBuffer, { allowEmpty: true });
  if (!parsed.success) {
    throw new Error(parsed.error || 'Failed to parse Excel/VSM_Database.xlsx');
  }
  const cleanedMaps = parsed.maps.filter((m) => !LEGACY_DUMMY_MAP_IDS.has(m.id));
  const normalizedMaps = ensureProjectTrackingNumbers(cleanedMaps);
  const trackingChanged = normalizedMaps.some(
    (m, idx) => m.trackingNumber !== cleanedMaps[idx]?.trackingNumber
  );
  if (cleanedMaps.length !== parsed.maps.length || trackingChanged) {
    const bytes = exportMapsToExcelBytes(normalizedMaps);
    writeExcelBytesAtomic(bytes);
  }
  const sidecar = readReviewHistorySidecar();
  const hydratedMaps = normalizedMaps.map((m) => {
    const meta = sidecar[m.id];
    if (!meta) return m;
    return {
      ...m,
      ...(typeof meta.revisionNumber === 'number' ? { revisionNumber: meta.revisionNumber } : {}),
      ...(Array.isArray(meta.reviewHistory) ? { reviewHistory: meta.reviewHistory } : {}),
    };
  });
  return {
    maps: hydratedMaps,
    warnings: parsed.warnings,
    ...getExcelFileMeta(),
  };
}

function validateMapsPayload(maps: unknown): maps is ValueStreamMap[] {
  if (!Array.isArray(maps)) return false;
  return maps.every(
    (m) =>
      m &&
      typeof m === 'object' &&
      typeof (m as ValueStreamMap).id === 'string' &&
      typeof (m as ValueStreamMap).title === 'string' &&
      Array.isArray((m as ValueStreamMap).processes) &&
      typeof (m as ValueStreamMap).demand === 'object'
  );
}

async function startServer() {
  // Immediately ensure Excel/VSM_Database.xlsx exists on server launch (never overwriting existing data)
  ensureExcelDatabaseExists();

  const app = express();
  app.use(express.json({ limit: '30mb' }));

  // GET /api/excel-db — Read all VSM data directly from Excel/VSM_Database.xlsx
  app.get('/api/excel-db', (_req, res) => {
    try {
      const data = readExcelDatabaseFromDisk();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        ...data,
      });
    } catch (err: unknown) {
      const message = (err as Error)?.message || 'Failed to read Excel database.';
      res.status(500).json({
        success: false,
        error: message,
        relativePath: EXCEL_RELATIVE_PATH,
        filePath: EXCEL_FILE_PATH,
      });
    }
  });

  // PUT /api/excel-db — Automatically persist all VSM data into Excel/VSM_Database.xlsx
  app.put('/api/excel-db', async (req, res) => {
    const incomingMaps = req.body?.maps;
    if (!validateMapsPayload(incomingMaps)) {
      res.status(400).json({
        success: false,
        error: 'Invalid VSM dataset payload. Expected an array of Value Stream Maps.',
      });
      return;
    }

    // Strip any legacy dummy maps (e.g. if an already-open older browser tab flushes on unload)
    const strippedMaps = incomingMaps.filter((m) => !LEGACY_DUMMY_MAP_IDS.has(m.id));
    if (incomingMaps.length > 0 && strippedMaps.length === 0) {
      // Stale tab tried to flush ONLY old dummy data — ignore so real user data or clean slate is untouched
      const currentMeta = getExcelFileMeta();
      res.json({
        success: true,
        mapCount: 0,
        ignoredLegacyDemoFlush: true,
        ...currentMeta,
      });
      return;
    }

    const sanitizedMaps = ensureProjectTrackingNumbers(strippedMaps);

    try {
      const result = await (writeQueue = writeQueue
        .catch(() => undefined)
        .then(() => {
          const bytes = exportMapsToExcelBytes(sanitizedMaps);
          writeExcelBytesAtomic(bytes);
          writeReviewHistorySidecar(sanitizedMaps);
          return getExcelFileMeta();
        }));

      res.json({
        success: true,
        mapCount: sanitizedMaps.length,
        ...(result as ReturnType<typeof getExcelFileMeta>),
      });
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
        res.status(423).json({
          success: false,
          error:
            'Excel/VSM_Database.xlsx is currently open and locked in Microsoft Excel. Please close the file in Excel and click Save Now.',
          relativePath: EXCEL_RELATIVE_PATH,
          filePath: EXCEL_FILE_PATH,
        });
        return;
      }
      res.status(500).json({
        success: false,
        error: (err as Error)?.message || 'Failed to write Excel/VSM_Database.xlsx',
        relativePath: EXCEL_RELATIVE_PATH,
        filePath: EXCEL_FILE_PATH,
      });
    }
  });

  // GET /api/excel-db/download — Download the constant Excel/VSM_Database.xlsx file
  app.get('/api/excel-db/download', (_req, res) => {
    try {
      ensureExcelDatabaseExists();
      res.download(EXCEL_FILE_PATH, EXCEL_FILE_NAME);
    } catch (err: unknown) {
      res.status(500).json({
        success: false,
        error: (err as Error)?.message || 'Failed to download Excel database.',
      });
    }
  });

  // POST /api/excel-db/reset — Reset Excel/VSM_Database.xlsx to a clean empty database
  app.post('/api/excel-db/reset', async (_req, res) => {
    try {
      const meta = await (writeQueue = writeQueue
        .catch(() => undefined)
        .then(() => {
          const bytes = exportMapsToExcelBytes([]);
          writeExcelBytesAtomic(bytes);
          writeReviewHistorySidecar([]);
          return getExcelFileMeta();
        }));

      res.json({
        success: true,
        maps: [],
        ...(meta as ReturnType<typeof getExcelFileMeta>),
      });
    } catch (err: unknown) {
      res.status(500).json({
        success: false,
        error: (err as Error)?.message || 'Failed to reset Excel database.',
      });
    }
  });

  // POST /api/kaizen-files — Persist Kaizen workshop presentations safely on disk
  // so Excel/VSM_Database.xlsx never hits Excel's 32,767-character cell limit
  app.post('/api/kaizen-files', (req, res) => {
    try {
      const rawName = typeof req.body?.fileName === 'string' ? req.body.fileName : '';
      const rawData = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';

      const sanitized = sanitizeAttachmentFileName(rawName);
      if (!sanitized) {
        res.status(400).json({
          success: false,
          error:
            'Unsupported or invalid file type. Allowed: .pptx, .ppt, .pdf, .docx, .doc, .xlsx, .xls, .key, .odp, .png, .jpg.',
        });
        return;
      }

      if (!rawData) {
        res.status(400).json({
          success: false,
          error: 'Missing file content.',
        });
        return;
      }

      const base64Body = rawData.includes(',') ? rawData.split(',')[1] || '' : rawData;
      const fileBuffer = Buffer.from(base64Body, 'base64');
      if (fileBuffer.length === 0 || fileBuffer.length > MAX_ATTACHMENT_BYTES) {
        res.status(400).json({
          success: false,
          error: 'File must be between 1 byte and 20 MB.',
        });
        return;
      }

      ensureAttachmentsDirectory();
      const targetPath = resolveConfinedAttachmentPath(sanitized.storedName);
      if (!targetPath) {
        res.status(400).json({ success: false, error: 'Invalid storage filename.' });
        return;
      }

      fs.writeFileSync(targetPath, fileBuffer);
      res.json({
        success: true,
        fileName: sanitized.cleanOriginal,
        storedName: sanitized.storedName,
        url: `/api/kaizen-files/${encodeURIComponent(sanitized.storedName)}`,
        sizeBytes: fileBuffer.length,
      });
    } catch (err: unknown) {
      res.status(500).json({
        success: false,
        error: (err as Error)?.message || 'Failed to store Kaizen presentation file.',
      });
    }
  });

  // GET /api/kaizen-files/:fileName — Download a persisted Kaizen presentation file safely
  app.get('/api/kaizen-files/:fileName', (req, res) => {
    try {
      const requested = req.params.fileName;
      const resolvedPath = resolveConfinedAttachmentPath(requested);
      if (!resolvedPath || !fs.existsSync(resolvedPath)) {
        res.status(404).json({ success: false, error: 'Presentation file not found.' });
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.download(resolvedPath, path.basename(resolvedPath));
    } catch (err: unknown) {
      res.status(500).json({
        success: false,
        error: (err as Error)?.message || 'Failed to download presentation file.',
      });
    }
  });

  // GET /api/multiline-db — Load persisted Multi-Line & Mixed-Model VSM networks
  const MULTILINE_DB_PATH = path.join(EXCEL_DIR, 'VSM_MultiLine_Networks.json');
  const MULTILINE_TEMP_PATH = path.join(EXCEL_DIR, '.VSM_MultiLine_Networks.json.tmp');

  app.get('/api/multiline-db', (_req, res) => {
    try {
      ensureExcelDirectory();
      if (!fs.existsSync(MULTILINE_DB_PATH)) {
        res.json({ success: true, networks: [] });
        return;
      }
      const raw = fs.readFileSync(MULTILINE_DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      res.json({
        success: true,
        networks: Array.isArray(parsed) ? parsed : [],
      });
    } catch (err: unknown) {
      res.status(500).json({
        success: false,
        error: (err as Error)?.message || 'Failed to read Multi-Line VSM networks.',
      });
    }
  });

  // PUT /api/multiline-db — Atomically persist Multi-Line & Mixed-Model VSM networks
  app.put('/api/multiline-db', (req, res) => {
    try {
      const incoming = req.body?.networks;
      if (!Array.isArray(incoming)) {
        res.status(400).json({ success: false, error: 'Body must contain a "networks" array.' });
        return;
      }
      ensureExcelDirectory();
      fs.writeFileSync(MULTILINE_TEMP_PATH, JSON.stringify(incoming, null, 2), 'utf-8');
      fs.renameSync(MULTILINE_TEMP_PATH, MULTILINE_DB_PATH);
      res.json({ success: true, count: incoming.length });
    } catch (err: unknown) {
      res.status(500).json({
        success: false,
        error: (err as Error)?.message || 'Failed to save Multi-Line VSM networks.',
      });
    }
  });

  // GET /api/ssm-db — Load persisted Service VSM (Service SSM) projects
  const SSM_DB_PATH = path.join(EXCEL_DIR, 'VSM_Service_SSM.json');
  const SSM_TEMP_PATH = path.join(EXCEL_DIR, '.VSM_Service_SSM.json.tmp');

  app.get('/api/ssm-db', (_req, res) => {
    try {
      ensureExcelDirectory();
      if (!fs.existsSync(SSM_DB_PATH)) {
        res.json({ success: true, projects: [] });
        return;
      }
      const raw = fs.readFileSync(SSM_DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        projects: Array.isArray(parsed) ? parsed : [],
      });
    } catch (err: unknown) {
      res.status(500).json({
        success: false,
        error: (err as Error)?.message || 'Failed to read Service VSM projects.',
      });
    }
  });

  // PUT /api/ssm-db — Atomically persist Service VSM (Service SSM) projects
  app.put('/api/ssm-db', (req, res) => {
    try {
      const incoming = req.body?.projects;
      if (!Array.isArray(incoming)) {
        res.status(400).json({ success: false, error: 'Body must contain a "projects" array.' });
        return;
      }
      ensureExcelDirectory();
      fs.writeFileSync(SSM_TEMP_PATH, JSON.stringify(incoming, null, 2), 'utf-8');
      fs.renameSync(SSM_TEMP_PATH, SSM_DB_PATH);
      res.json({ success: true, count: incoming.length });
    } catch (err: unknown) {
      res.status(500).json({
        success: false,
        error: (err as Error)?.message || 'Failed to save Service VSM projects.',
      });
    }
  });

  // Mount Vite dev middleware in development, or serve built dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[VSM Studio] Local server running at http://localhost:${PORT}`);
    console.log(`[Excel DB] Constant database file: ${EXCEL_FILE_PATH}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VSM Studio server:', err);
  process.exit(1);
});
