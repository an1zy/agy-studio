'use strict';

const fs = require('fs');
const crypto = require('crypto');

const INTEGRITY_BLOCK_SIZE = 4 * 1024 * 1024; // 4 MiB, standard Electron ASAR block size

/**
 * Compute Electron-compatible SHA256 integrity metadata for a file buffer.
 */
function computeIntegrity(buffer) {
  const hash = crypto.createHash('sha256').update(buffer).digest('hex');
  const blocks = [];
  if (buffer.length === 0) {
    blocks.push(crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
  } else {
    for (let offset = 0; offset < buffer.length; offset += INTEGRITY_BLOCK_SIZE) {
      const slice = buffer.subarray(offset, Math.min(offset + INTEGRITY_BLOCK_SIZE, buffer.length));
      blocks.push(crypto.createHash('sha256').update(slice).digest('hex'));
    }
  }
  return {
    algorithm: 'SHA256',
    hash,
    blockSize: INTEGRITY_BLOCK_SIZE,
    blocks,
  };
}

/**
 * Read and parse an Electron ASAR archive into header JSON and raw body base offset.
 */
function readAsar(asarPath) {
  const buf = fs.readFileSync(asarPath);
  if (buf.length < 16) {
    throw new Error('Invalid ASAR file: too small');
  }
  const outerSize = buf.readUInt32LE(0);
  const headerSize = buf.readUInt32LE(4);
  const innerPayloadSize = buf.readUInt32LE(8);
  const jsonByteLength = buf.readUInt32LE(12);

  if (outerSize !== 4 || headerSize !== innerPayloadSize + 4) {
    throw new Error(`Invalid ASAR pickle header (${outerSize}, ${headerSize}, ${innerPayloadSize})`);
  }

  const jsonStart = 16;
  const jsonEnd = jsonStart + jsonByteLength;
  if (jsonEnd > buf.length) {
    throw new Error('Corrupt ASAR header: JSON extends past EOF');
  }

  const header = JSON.parse(buf.subarray(jsonStart, jsonEnd).toString('utf8'));
  const baseOffset = 8 + headerSize;

  return { buf, header, baseOffset };
}

/**
 * Navigate to a node inside the ASAR header tree.
 */
function getEntry(header, relPath) {
  const parts = relPath.replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean);
  let node = header;
  for (const part of parts) {
    if (!node || !node.files || !(part in node.files)) {
      return null;
    }
    node = node.files[part];
  }
  return node;
}

/**
 * Read a single file's Buffer from an already-parsed ASAR object.
 */
function readFileFromAsar(asarObj, relPath) {
  const entry = getEntry(asarObj.header, relPath);
  if (!entry || entry.files) {
    return null;
  }
  if (entry.unpacked) {
    throw new Error(`Cannot read unpacked file from archive directly: ${relPath}`);
  }
  const start = asarObj.baseOffset + Number(entry.offset);
  const end = start + Number(entry.size);
  return asarObj.buf.subarray(start, end);
}

/**
 * Set or remove a file node in the ASAR header tree.
 */
function setHeaderEntry(header, relPath, entryData) {
  const parts = relPath.replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean);
  let node = header;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (!node.files) node.files = {};
    if (!node.files[part]) node.files[part] = { files: {} };
    node = node.files[part];
  }
  const leaf = parts[parts.length - 1];
  if (!node.files) node.files = {};
  if (entryData === null) {
    delete node.files[leaf];
  } else {
    node.files[leaf] = entryData;
  }
}

/**
 * Repack an ASAR archive with a map of overrides:
 *   modifications: { 'dist/main.js': Buffer, 'dist/themeInjector.js': Buffer | null }
 * Passing `null` removes that file from the archive.
 * All untouched packed files are copied verbatim preserving metadata and integrity.
 */
function writePatchedAsar(srcAsarPath, dstAsarPath, modifications) {
  const asarObj = readAsar(srcAsarPath);
  const oldHeader = asarObj.header;
  const oldBuf = asarObj.buf;
  const oldBase = asarObj.baseOffset;

  // Deep clone header so we can rebuild offsets cleanly
  const newHeader = JSON.parse(JSON.stringify(oldHeader));

  // Normalize modification paths
  const modMap = new Map();
  for (const [k, v] of Object.entries(modifications)) {
    const norm = k.replace(/\\/g, '/').replace(/^\/+/, '');
    modMap.set(norm, v === null ? null : Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8'));
  }

  // Apply deletions and add placeholders for new files
  for (const [normPath, value] of modMap.entries()) {
    if (value === null) {
      setHeaderEntry(newHeader, normPath, null);
    } else if (!getEntry(newHeader, normPath)) {
      setHeaderEntry(newHeader, normPath, { size: value.length, offset: '0' });
    }
  }

  // Walk tree in deterministic order, collect buffers & recalculate offsets
  const chunks = [];
  let currentOffset = 0;

  function traverse(node, prefix) {
    if (!node.files) return;
    for (const key of Object.keys(node.files)) {
      const child = node.files[key];
      const fullPath = prefix ? `${prefix}/${key}` : key;

      if (child.files) {
        traverse(child, fullPath);
        continue;
      }

      if (child.unpacked || child.link !== undefined) {
        continue;
      }

      if (modMap.has(fullPath)) {
        const newData = modMap.get(fullPath);
        child.size = newData.length;
        child.offset = String(currentOffset);
        child.integrity = computeIntegrity(newData);
        chunks.push(newData);
        currentOffset += newData.length;
      } else {
        const origEntry = getEntry(oldHeader, fullPath);
        if (!origEntry || origEntry.offset === undefined) {
          throw new Error(`Missing original offset for ${fullPath}`);
        }
        const origStart = oldBase + Number(origEntry.offset);
        const origSize = Number(origEntry.size);
        const slice = oldBuf.subarray(origStart, origStart + origSize);
        child.size = origSize;
        child.offset = String(currentOffset);
        chunks.push(slice);
        currentOffset += origSize;
      }
    }
  }

  traverse(newHeader, '');

  // Serialize Pickle header (4-byte aligned)
  const jsonBuf = Buffer.from(JSON.stringify(newHeader), 'utf8');
  const padLen = (4 - (jsonBuf.length % 4)) % 4;
  const padBuf = Buffer.alloc(padLen, 0);
  const innerPayloadSize = 4 + jsonBuf.length + padLen;
  const headerSize = innerPayloadSize + 4;

  const prefixBuf = Buffer.alloc(16);
  prefixBuf.writeUInt32LE(4, 0);
  prefixBuf.writeUInt32LE(headerSize, 4);
  prefixBuf.writeUInt32LE(innerPayloadSize, 8);
  prefixBuf.writeUInt32LE(jsonBuf.length, 12);

  // Write atomically via temp file
  const tmpPath = `${dstAsarPath}.tmp-${process.pid}-${Date.now()}`;
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeSync(fd, prefixBuf);
    fs.writeSync(fd, jsonBuf);
    if (padLen > 0) fs.writeSync(fd, padBuf);
    for (const chunk of chunks) {
      if (chunk.length > 0) {
        fs.writeSync(fd, chunk);
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  fs.renameSync(tmpPath, dstAsarPath);
}

module.exports = {
  readAsar,
  readFileFromAsar,
  getEntry,
  writePatchedAsar,
  computeIntegrity,
};
