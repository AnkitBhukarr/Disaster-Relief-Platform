import mongoose from 'mongoose';

const organizationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, unique: true, maxlength: 120 },
    type: { type: String, enum: ['NGO', 'GOVERNMENT', 'COMMUNITY', 'OTHER'], default: 'NGO' },
    // Identity reviewed by an admin; unreviewed orgs are labelled as such in the UI.
    isVerified: { type: Boolean, default: false },
    description: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);

export const Organization = mongoose.model('Organization', organizationSchema);
