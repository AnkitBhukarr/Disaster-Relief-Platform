import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { env } from '../../config/env.js';
import { badRequest } from '../../utils/http.js';

// Files live outside any static route and are only served through an authorization check.
const uploadRoot = path.resolve(env.uploadDir, 'private');

export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadBytes, files: 1, fields: 5 },
});

// Detect type from magic bytes; never trust the filename or client-declared MIME type.
export function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

export const MIME_BY_EXT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export async function saveImage(file) {
  const type = sniffImage(file?.buffer);
  if (!type) throw badRequest('Only JPEG, PNG or WebP images are allowed');
  await fs.mkdir(uploadRoot, { recursive: true });
  const name = `${crypto.randomUUID()}.${type.ext}`;
  await fs.writeFile(path.join(uploadRoot, name), file.buffer, { mode: 0o600 });
  return name;
}

export function imagePath(name) {
  // Stored names are server-generated; still guard against traversal.
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(name)) return null;
  return path.join(uploadRoot, name);
}
