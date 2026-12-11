import mongoose from 'mongoose';
import { z } from 'zod';

export const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid id');
export const idParams = z.object({ id: objectId });
export const sameId = (a, b) => !!a && !!b && String(a._id ?? a) === String(b._id ?? b);
