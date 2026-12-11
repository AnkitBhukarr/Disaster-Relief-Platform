import mongoose from 'mongoose';
import multer from 'multer';
import { ApiError } from '../utils/http.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({
      success: false,
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
    return res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'Validation failed', details } });
  }
  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: `Invalid ${err.path}` } });
  }
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Image is too large' : 'Invalid upload';
    return res.status(400).json({ success: false, error: { code: 'BAD_UPLOAD', message } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'Malformed JSON body' } });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ success: false, error: { code: 'CONFLICT', message: 'Duplicate value' } });
  }
  console.error(err);
  return res.status(500).json({ success: false, error: { code: 'INTERNAL', message: 'Something went wrong' } });
}
