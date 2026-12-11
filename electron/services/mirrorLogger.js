import fs from 'fs';
import path from 'path';
import os from 'os';

const LOGS_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub', 'logs');
const MIRROR_LOG_FILE = path.join(LOGS_DIR, 'mirror-diagnostics.log');
const MAX_LOG_BYTES = 350 * 1024;
const KEEP_LOG_BYTES = 200 * 1024;

let writeQueue = Promise.resolve();
let writtenSinceSizeCheck = 0;

function formatMeta(meta) {
  if (meta == null) return '';
  if (typeof meta === 'string') return ` | ${meta}`;
  try {
    return ` | ${JSON.stringify(meta)}`;
  } catch {
    return '';
  }
}

async function appendLineSafe(line) {
  try {
    await fs.promises.mkdir(LOGS_DIR, { recursive: true });
    writtenSinceSizeCheck += Buffer.byteLength(line, 'utf8');
    if (writtenSinceSizeCheck >= 16 * 1024) {
      writtenSinceSizeCheck = 0;
      try {
        const st = await fs.promises.stat(MIRROR_LOG_FILE);
        if (st.size > MAX_LOG_BYTES) {
          const buf = await fs.promises.readFile(MIRROR_LOG_FILE);
          const trimmed = buf.subarray(Math.max(0, buf.length - KEEP_LOG_BYTES));
          const firstNewline = trimmed.indexOf(10);
          const cleanSlice = firstNewline >= 0 ? trimmed.subarray(firstNewline + 1) : trimmed;
          await fs.promises.writeFile(MIRROR_LOG_FILE, cleanSlice);
        }
      } catch {}
    }
    await fs.promises.appendFile(MIRROR_LOG_FILE, line, 'utf8');
  } catch {}
}

export function getMirrorLogPath() {
  return MIRROR_LOG_FILE;
}

/**
 * Append a non-blocking, size-bounded diagnostic line for Screen Mirror & ADB investigations.
 */
export function logMirrorDiag(tag, message, meta = null) {
  const cleanMsg = String(message || '').replace(/[\r\n]+/g, ' ').trim();
  if (!cleanMsg) return;
  const line = `[${new Date().toISOString()}] [${String(tag || 'MIRROR').toUpperCase()}] ${cleanMsg}${formatMeta(meta)}\n`;
  writeQueue = writeQueue.then(() => appendLineSafe(line), () => appendLineSafe(line));
}
