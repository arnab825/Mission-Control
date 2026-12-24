import mongoose, { Schema, Document } from "mongoose";

export interface IAdminConfig extends Document {
  key: string;
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
  sessionSecret: string;
  resetTokenHash?: string;
  resetTokenExpiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AdminConfigSchema = new Schema<IAdminConfig>(
  {
    key: { type: String, required: true, unique: true, default: "primary" },
    passwordHash: { type: String, required: true },
    passwordSalt: { type: String, required: true },
    iterations: { type: Number, required: true, default: 100000 },
    sessionSecret: { type: String, required: true },
    resetTokenHash: { type: String },
    resetTokenExpiresAt: { type: Date },
  },
  { timestamps: true }
);

export default mongoose.models.AdminConfig ||
  mongoose.model<IAdminConfig>("AdminConfig", AdminConfigSchema);
