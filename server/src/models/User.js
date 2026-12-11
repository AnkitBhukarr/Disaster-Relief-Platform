import mongoose from 'mongoose';
import { ROLE_LIST } from '../constants.js';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLE_LIST, required: true, default: 'REPORTER' },
    phone: { type: String, trim: true, maxlength: 30 },
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    isActive: { type: Boolean, default: true },
    lastLoginAt: Date,
  },
  { timestamps: true },
);

userSchema.index({ role: 1, isActive: 1 });

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    name: this.name,
    email: this.email,
    role: this.role,
    phone: this.phone || null,
    organizationId: this.organizationId?._id?.toString?.() ?? this.organizationId?.toString() ?? null,
    organization: this.organizationId?.name ? { id: this.organizationId._id.toString(), name: this.organizationId.name } : undefined,
    isActive: this.isActive,
    createdAt: this.createdAt,
  };
};

export const User = mongoose.model('User', userSchema);
