import mongoose, { Document, Schema } from "mongoose";

export interface CompanyModel extends Document {
  name: string;
  address: string;
  description?: string;
  contactPerson: string;
  contactEmail: string;
  contactPhone?: string;
  supervisor?: string;
  safeZone?: {
    type: { type: string, enum: ['Polygon'] };
    coordinates: number[][][];
  };
  safeZoneLabel?: string;
  program: 'BSIT' | 'BSBA' | 'ALL';
}

const CompanySchema = new Schema<CompanyModel>(
  {
    name: {
      type: String,
      required: true,
    },
    address: {
      type: String,
      required: true,
    },
    description: {
      type: String,
    },
    contactPerson: {
      type: String,
      required: true,
      unique: true,
    },
    contactEmail: {
      type: String,
      required: true,
    },
    contactPhone: {
      type: String,
    },
    supervisor: {
      type: String,
      required: false,
    },
    safeZone: {
      type: {
        type: String,
        enum: ['Polygon'],
        required: false
      },
      coordinates: {
        type: [[[Number]]], // Array of arrays of arrays of numbers
        required: false
      }
    },
    safeZoneLabel: {
      type: String,
      required: false
    },
    program: {
      type: String,
      enum: ['BSIT', 'BSBA', 'ALL'],
      default: 'ALL',
      required: true
    }
  },
  { timestamps: true }
);

export const Company = mongoose.model<CompanyModel>("Company", CompanySchema);
