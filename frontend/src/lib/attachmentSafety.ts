export type AttachmentCategory = "image" | "pdf" | "other";

export interface AttachmentClassification {
  category: AttachmentCategory;
  isHighRisk: boolean;
}

const SAFE_RASTER_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
]);

const HIGH_RISK_EXTENSIONS = new Set([
  ".exe",
  ".bat",
  ".cmd",
  ".sh",
  ".msi",
  ".dmg",
  ".apk",
  ".js",
  ".mjs",
  ".vbs",
  ".ps1",
  ".html",
  ".htm",
  ".svg",
  ".zip",
  ".rar",
  ".7z",
  ".iso",
]);

const HIGH_RISK_MIMES = new Set([
  "image/svg+xml",
  "text/html",
  "application/xhtml+xml",
  "application/javascript",
  "text/javascript",
  "application/ecmascript",
  "application/x-msdownload",
  "application/x-executable",
  "application/x-sh",
  "application/x-shellscript",
  "application/x-bat",
  "application/x-msi",
  "application/x-apple-diskimage",
  "application/vnd.android.package-archive",
  "application/zip",
  "application/x-zip-compressed",
  "application/x-rar-compressed",
  "application/vnd.rar",
  "application/x-7z-compressed",
  "application/x-iso9660-image",
]);

function normalizeMime(mime?: string | null): string {
  return (mime ?? "").split(";")[0].trim().toLowerCase();
}

function getExtension(name?: string | null): string {
  const clean = (name ?? "").trim().toLowerCase();
  const dotIdx = clean.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === clean.length - 1) return "";
  return clean.slice(dotIdx);
}

export function classifyAttachment(
  mimeType?: string | null,
  fileName?: string | null
): AttachmentClassification {
  const mime = normalizeMime(mimeType);
  const ext = getExtension(fileName);

  // Never treat SVG as a safe raster image
  if (mime === "image/svg+xml" || ext === ".svg") {
    return { category: "other", isHighRisk: true };
  }

  if (SAFE_RASTER_MIMES.has(mime)) {
    return { category: "image", isHighRisk: false };
  }

  if (
    mime === "application/pdf" ||
    (ext === ".pdf" && (mime === "" || mime === "application/octet-stream"))
  ) {
    return { category: "pdf", isHighRisk: false };
  }

  const isHighRisk = HIGH_RISK_EXTENSIONS.has(ext) || HIGH_RISK_MIMES.has(mime);
  return { category: "other", isHighRisk };
}
