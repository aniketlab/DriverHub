/**
 * Shared Annex-B H.264 parsing and byte formatting utilities used by both
 * Screen Mirror and Phone Webcam WebCodecs decoders.
 */

export function extractAvcCodecFromAnnexB(data) {
  for (let i = 0; i < data.length - 6; i++) {
    const isStart4 = data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 1;
    const isStart3 = !isStart4 && data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1;
    if (!isStart4 && !isStart3) continue;
    const nalStart = i + (isStart4 ? 4 : 3);
    if (nalStart + 3 >= data.length) break;
    if ((data[nalStart] & 0x1f) === 7) {
      const hex = (b) => b.toString(16).padStart(2, '0');
      return `avc1.${hex(data[nalStart + 1])}${hex(data[nalStart + 2])}${hex(data[nalStart + 3])}`;
    }
  }
  return 'avc1.42E01F';
}

export function isAnnexBKeyframe(bytes) {
  if (!bytes || bytes.length < 5) return false;
  for (let i = 0; i < bytes.length - 4; i++) {
    let scLen = 0;
    if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) scLen = 3;
    else if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 0 && bytes[i + 3] === 1) scLen = 4;
    if (scLen === 0) continue;
    const nalIdx = i + scLen;
    if (nalIdx < bytes.length && (bytes[nalIdx] & 0x1f) === 5) {
      return true;
    }
    i = nalIdx;
  }
  return false;
}

export function concatUint8(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export function formatTransferBytes(bytes) {
  const val = Number(bytes) || 0;
  if (val < 1024) return `${val} B`;
  if (val < 1024 * 1024) return `${(val / 1024).toFixed(0)} KB`;
  if (val < 1024 * 1024 * 1024) return `${(val / (1024 * 1024)).toFixed(1)} MB`;
  return `${(val / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
