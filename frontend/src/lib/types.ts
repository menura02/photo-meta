export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export interface Field {
  key: string;
  label: string;
  explanation: string;
  value: Json;
  raw: Record<string, Json>;
}

export interface Group {
  id: "image" | "device" | "dates" | "location";
  label: string;
  fields: Field[];
}

export interface Inspection {
  metadata_status: "present" | "absent" | "unverified";
  size_bytes: number;
  coordinates: { latitude: number; longitude: number } | null;
  groups: Group[];
  other_metadata: Field[];
  inventory?: MetadataCategory[] | null;
  unreadable_categories?: MetadataCategory[];
  location_fields?: string[];
  metadata_read_partial?: boolean;
}

export type Phase = "idle" | "inspecting" | "sanitizing" | "suggesting";

export type ImageFormat = "JPEG" | "PNG" | "WEBP";
export type Policy = "all" | "location" | "portfolio" | "archive";
export type MetadataCategory = "exif" | "xmp" | "iptc" | "gps" | "location" | "comments" | "thumbnails" | "icc";
export type VerificationStatus = "removed" | "preserved" | "absent" | "unverified";
export type Mask = [left: number, top: number, width: number, height: number];
export type Suggestion = { kind: "face" | "plate" | "text"; box: Mask };

export interface ImageSnapshot {
  format: ImageFormat;
  width: number;
  height: number;
  size_bytes: number;
  sha256?: string;
}

export interface VerificationResult {
  verified: boolean;
  sha256: string;
  size_bytes: number;
}

export interface VerificationReceipt {
  policy: Policy | "edit";
  before: ImageSnapshot;
  after: ImageSnapshot;
  orientation_corrected: boolean;
  reencoded: boolean;
  source_read_partial?: boolean;
  redacted_regions?: number;
  field_status?: Record<string, VerificationStatus>;
  comparison?: { tag: string; before: Json; after: Json; status: "removed" | "preserved" | "changed" }[];
  categories: Record<MetadataCategory, VerificationStatus>;
}

export interface VerifiedPhoto {
  blob: Blob;
  receipt: VerificationReceipt;
}
