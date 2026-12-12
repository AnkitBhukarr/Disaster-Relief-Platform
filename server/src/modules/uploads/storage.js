import crypto from 'node:crypto';
import mongoose from 'mongoose';
import multer from 'multer';
import { env } from '../../config/env.js';
import { badRequest } from '../../utils/http.js';

// Photos live in MongoDB GridFS, not on local disk, so they survive restarts on hosts with
// ephemeral disks (Render free tier). They are never served statically: only through the
// authorized GET /api/reports/:id/images/:index route.
export const IMAGE_BUCKET = 'reportImages';

let bucket = null;
let bucketDb = null;

function getBucket() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database is not connected');
  // Recreate after a reconnect (tests and demo reset reconnect to the same database).
  if (!bucket || bucketDb !== db) {
    bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: IMAGE_BUCKET });
    bucketDb = db;
  }
  return bucket;
}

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

// Stored names are server-generated; anything else is refused before touching the database.
const STORED_NAME = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

// Returns the server-generated name kept on the report (`<uuid>.<ext>`).
export async function saveImage(file) {
  const type = sniffImage(file?.buffer);
  if (!type) throw badRequest('Only JPEG, PNG or WebP images are allowed');
  const name = `${crypto.randomUUID()}.${type.ext}`;
  await new Promise((resolve, reject) => {
    const upload = getBucket().openUploadStream(name, { metadata: { contentType: type.mime } });
    upload.once('error', reject);
    upload.once('finish', resolve);
    upload.end(file.buffer);
  });
  return name;
}

// Looks up a stored image by name. Returns null for unknown or malformed names.
export async function findImage(name) {
  if (typeof name !== 'string' || !STORED_NAME.test(name)) return null;
  const [doc] = await getBucket().find({ filename: name }).limit(1).toArray();
  if (!doc) return null;
  return { id: doc._id, length: doc.length, mime: MIME_BY_EXT[name.split('.').pop()] };
}

export function openImageStream(id) {
  return getBucket().openDownloadStream(id);
}

// Used by demo reset / seeding: removes every stored photo along with the reports.
export async function clearImages() {
  const db = mongoose.connection.db;
  if (!db) return;
  await Promise.all([
    db.collection(`${IMAGE_BUCKET}.files`).deleteMany({}),
    db.collection(`${IMAGE_BUCKET}.chunks`).deleteMany({}),
  ]);
}
