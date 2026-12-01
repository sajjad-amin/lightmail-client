import { describe, expect, it } from "vitest";
import { classifyAttachment } from "./attachmentSafety";

describe("classifyAttachment", () => {
  it("classifies safe raster images as image with isHighRisk=false", () => {
    expect(classifyAttachment("image/png", "photo.png")).toEqual({
      category: "image",
      isHighRisk: false,
    });
    expect(classifyAttachment("image/jpeg; charset=utf-8", "photo.jpg")).toEqual({
      category: "image",
      isHighRisk: false,
    });
    expect(classifyAttachment("image/webp", "banner.webp")).toEqual({
      category: "image",
      isHighRisk: false,
    });
    expect(classifyAttachment("image/gif", "anim.gif")).toEqual({
      category: "image",
      isHighRisk: false,
    });
  });

  it("never classifies SVG as image and marks it high risk", () => {
    expect(classifyAttachment("image/svg+xml", "vector.svg")).toEqual({
      category: "other",
      isHighRisk: true,
    });
    expect(classifyAttachment("application/octet-stream", "vector.svg")).toEqual({
      category: "other",
      isHighRisk: true,
    });
  });

  it("classifies PDF by MIME or octet-stream + .pdf extension", () => {
    expect(classifyAttachment("application/pdf", "invoice.pdf")).toEqual({
      category: "pdf",
      isHighRisk: false,
    });
    expect(classifyAttachment("application/octet-stream", "invoice.PDF")).toEqual({
      category: "pdf",
      isHighRisk: false,
    });
  });

  it("marks dangerous extensions and archives as high risk other", () => {
    expect(classifyAttachment("application/octet-stream", "setup.exe")).toEqual({
      category: "other",
      isHighRisk: true,
    });
    expect(classifyAttachment("text/html", "page.html")).toEqual({
      category: "other",
      isHighRisk: true,
    });
    expect(classifyAttachment("application/zip", "archive.zip")).toEqual({
      category: "other",
      isHighRisk: true,
    });
    expect(classifyAttachment("application/octet-stream", "script.ps1")).toEqual({
      category: "other",
      isHighRisk: true,
    });
  });

  it("marks benign non-previewable files as low risk other", () => {
    expect(classifyAttachment("text/plain", "notes.txt")).toEqual({
      category: "other",
      isHighRisk: false,
    });
    expect(classifyAttachment("text/csv", "report.csv")).toEqual({
      category: "other",
      isHighRisk: false,
    });
  });
});
