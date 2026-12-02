import { useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { Eye, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getBlobUrl, type AttachmentPart } from "@/lib/api";
import { loadDisplayPrefs, type DisplayPrefs } from "@/lib/displayPrefs";
import { splitHtmlQuote, splitPlainTextQuote } from "@/lib/quoteSplitter";

interface EmailBodyFrameProps {
  slot: number;
  htmlBody: string | null;
  textBody: string | null;
  inlineParts: AttachmentPart[];
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
}

interface SanitizedResult {
  html: string;
  blockedImages: number;
}

function trimTrailingEmptyNodes(container: HTMLElement) {
  const isEmptyNode = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) {
      return !(node.textContent ?? "").replace(/\u00a0/g, " ").trim();
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return false;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") return true;
    if (["img", "hr", "table", "video", "audio"].includes(tag)) return false;
    if (el.querySelector("img, hr, table, video, audio")) return false;
    return !(el.textContent ?? "").replace(/\u00a0/g, " ").trim();
  };

  while (container.lastChild && isEmptyNode(container.lastChild)) {
    container.removeChild(container.lastChild);
  }
}

export function sanitizeEmailHtml(
  rawHtml: string,
  slot: number,
  inlineParts: AttachmentPart[],
  allowRemoteImages: boolean
): SanitizedResult {
  let blockedImages = 0;

  const cidMap = new Map<string, AttachmentPart>();
  for (const part of inlineParts) {
    if (part.cid) {
      const cleanCid = part.cid.replace(/^<|>$/g, "").toLowerCase();
      cidMap.set(cleanCid, part);
    }
  }

  const clean = DOMPurify.sanitize(rawHtml, {
    FORBID_TAGS: [
      "script",
      "object",
      "embed",
      "form",
      "iframe",
      "frame",
      "frameset",
      "meta",
      "base",
      "link",
      "svg",
      "math",
    ],
    FORBID_ATTR: [
      "onerror",
      "onload",
      "onclick",
      "onmouseover",
      "onfocus",
      "onblur",
      "formaction",
    ],
    ALLOW_DATA_ATTR: false,
    WHOLE_DOCUMENT: false,
  });

  const parser = new DOMParser();
  const doc = parser.parseFromString(clean, "text/html");

  // Rewrite cid: and optionally block remote http/https images
  const imgs = Array.from(doc.querySelectorAll("img"));
  for (const img of imgs) {
    const src = (img.getAttribute("src") || "").trim();
    if (src.toLowerCase().startsWith("cid:")) {
      const cidKey = src.slice(4).replace(/^<|>$/g, "").toLowerCase();
      const part = cidMap.get(cidKey);
      if (part) {
        img.setAttribute(
          "src",
          getBlobUrl(slot, part.blobId, {
            name: part.name,
            type: part.type,
            inline: true,
          })
        );
      } else {
        img.removeAttribute("src");
      }
      continue;
    }

    if (/^https?:\/\//i.test(src) || src.startsWith("//")) {
      if (!allowRemoteImages) {
        blockedImages++;
        img.removeAttribute("src");
        img.setAttribute("data-blocked-remote", "1");
        if (!img.getAttribute("alt")) {
          img.setAttribute("alt", "[Remote image hidden]");
        }
      }
    }
  }

  // Block remote srcset/background/CSS url() when remote images are disabled
  if (!allowRemoteImages) {
    const withSrcset = Array.from(doc.querySelectorAll("[srcset]"));
    for (const el of withSrcset) {
      const val = el.getAttribute("srcset") || "";
      if (/https?:\/\//i.test(val) || val.includes("//")) {
        blockedImages++;
        el.removeAttribute("srcset");
      }
    }
    const withBg = Array.from(doc.querySelectorAll("[background]"));
    for (const el of withBg) {
      const val = (el.getAttribute("background") || "").trim();
      if (/^https?:\/\//i.test(val) || val.startsWith("//")) {
        blockedImages++;
        el.removeAttribute("background");
      }
    }
    const mediaEls = Array.from(
      doc.querySelectorAll("video, audio, source, track")
    );
    for (const el of mediaEls) {
      for (const attr of ["src", "poster"]) {
        const val = (el.getAttribute(attr) || "").trim();
        if (/^https?:\/\//i.test(val) || val.startsWith("//")) {
          blockedImages++;
          el.removeAttribute(attr);
        }
      }
    }
    const withStyle = Array.from(doc.querySelectorAll("[style]"));
    for (const el of withStyle) {
      const styleVal = el.getAttribute("style") || "";
      if (/url\s*\(\s*['"]?\s*(?:https?:|\/\/)/i.test(styleVal)) {
        blockedImages++;
        el.setAttribute(
          "style",
          styleVal.replace(/url\s*\(\s*['"]?\s*(?:https?:|\/\/)[^)]*\)/gi, "none")
        );
      }
    }
    const styleTags = Array.from(doc.querySelectorAll("style"));
    for (const tag of styleTags) {
      const css = tag.textContent || "";
      if (/url\s*\(\s*['"]?\s*(?:https?:|\/\/)|@import/i.test(css)) {
        blockedImages++;
        tag.textContent = css
          .replace(/@import[^;]+;/gi, "")
          .replace(/url\s*\(\s*['"]?\s*(?:https?:|\/\/)[^)]*\)/gi, "none");
      }
    }
  }

  // Force all links to open safely in a new tab
  const links = Array.from(doc.querySelectorAll("a[href]"));
  for (const link of links) {
    const href = (link.getAttribute("href") || "").trim();
    if (/^(javascript|vbscript|data):/i.test(href)) {
      link.removeAttribute("href");
    } else {
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    }
  }

  trimTrailingEmptyNodes(doc.body);

  return {
    html: doc.body.innerHTML,
    blockedImages,
  };
}

export function buildSrcDoc(bodyHtml: string, textScale = 1): string {
  const basePx = Math.round(14 * textScale);
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';" />
<style>
  :root { color-scheme: light; }
  html, body {
    margin: 0;
    padding: 0;
    height: auto !important;
    min-height: 0 !important;
    background: #ffffff;
    color: #18181b;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: ${basePx}px;
    line-height: 1.55;
    word-wrap: break-word;
    overflow-wrap: anywhere;
  }
  #lm-body-root {
    padding: 14px 16px;
  }
  #lm-body-root > :first-child { margin-top: 0; }
  #lm-body-root > :last-child { margin-bottom: 0; }
  #lm-body-root p { margin: 0 0 0.65em 0; }
  #lm-body-root h1 { font-size: 1.45em; font-weight: 700; margin: 0.6em 0 0.35em 0; line-height: 1.25; }
  #lm-body-root h2 { font-size: 1.25em; font-weight: 600; margin: 0.55em 0 0.3em 0; line-height: 1.3; }
  #lm-body-root h3 { font-size: 1.1em; font-weight: 600; margin: 0.5em 0 0.25em 0; line-height: 1.35; }
  #lm-body-root ul, #lm-body-root ol { margin: 0.35em 0 0.65em 0; padding-left: 1.4em; }
  #lm-body-root > :last-child:is(p, ul, ol, h1, h2, h3, pre, blockquote) { margin-bottom: 0; }
  img { max-width: 100%; height: auto; }
  pre, code { white-space: pre-wrap; max-width: 100%; overflow-x: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  pre { background: #f4f4f5; padding: 0.65em 0.8em; border-radius: 6px; margin: 0.5em 0; }
  blockquote {
    margin: 0.5rem 0 0.5rem 0.25rem;
    padding-left: 0.75rem;
    border-left: 2px solid #d4d4d8;
    color: #52525b;
  }
  a { color: #2563eb; }
  table { max-width: 100%; }
</style>
</head>
<body><div id="lm-body-root">${bodyHtml}</div></body>
</html>`;
}

export function EmailBodyFrame({
  slot,
  htmlBody,
  textBody,
  inlineParts,
  iframeRef: externalIframeRef,
}: EmailBodyFrameProps) {
  const [showRemoteImages, setShowRemoteImages] = useState(false);
  const [showQuoted, setShowQuoted] = useState(false);
  const [iframeHeight, setIframeHeight] = useState(44);
  const [textScale, setTextScale] = useState(() => {
    const p = loadDisplayPrefs();
    return p.mode === "text" ? p.scale / 100 : 1;
  });
  const internalIframeRef = useRef<HTMLIFrameElement | null>(null);
  const iframeRef = externalIframeRef ?? internalIframeRef;
  const resizeObserverRef = useRef<ResizeObserver | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      const p = (e as CustomEvent<DisplayPrefs>).detail;
      setTextScale(p?.mode === "text" ? p.scale / 100 : 1);
    };
    window.addEventListener("lightmail:display-prefs", handler);
    return () => window.removeEventListener("lightmail:display-prefs", handler);
  }, []);

  const htmlSplit = useMemo(() => {
    if (!htmlBody) return null;
    return splitHtmlQuote(htmlBody);
  }, [htmlBody]);

  const textSplit = useMemo(() => {
    if (htmlBody || !textBody) return null;
    return splitPlainTextQuote(textBody);
  }, [htmlBody, textBody]);

  const sanitizedMain = useMemo(() => {
    if (!htmlSplit) return null;
    return sanitizeEmailHtml(
      htmlSplit.mainHtml,
      slot,
      inlineParts,
      showRemoteImages
    );
  }, [htmlSplit, slot, inlineParts, showRemoteImages]);

  const sanitizedQuoted = useMemo(() => {
    if (!htmlSplit?.quotedHtml || !showQuoted) return null;
    return sanitizeEmailHtml(
      htmlSplit.quotedHtml,
      slot,
      inlineParts,
      showRemoteImages
    );
  }, [htmlSplit, showQuoted, slot, inlineParts, showRemoteImages]);

  const totalBlocked =
    (sanitizedMain?.blockedImages ?? 0) + (sanitizedQuoted?.blockedImages ?? 0);

  const combinedBodyHtml = useMemo(() => {
    if (!sanitizedMain) return null;
    if (showQuoted && sanitizedQuoted) {
      return `${sanitizedMain.html}<hr style="border:none;border-top:1px solid #e4e4e7;margin:12px 0;" />${sanitizedQuoted.html}`;
    }
    return sanitizedMain.html;
  }, [sanitizedMain, sanitizedQuoted, showQuoted]);

  const syncHeight = () => {
    const el = iframeRef.current;
    if (!el) return;
    try {
      const doc = el.contentDocument;
      const root = doc?.getElementById("lm-body-root") ?? doc?.body;
      if (root) {
        const measured = Math.max(
          root.getBoundingClientRect().height,
          root.offsetHeight
        );
        const next = Math.max(44, Math.ceil(measured));
        setIframeHeight(next);
      }
    } catch {
      // ignore if sandbox restricts
    }
  };

  const handleIframeLoad = () => {
    syncHeight();
    const el = iframeRef.current;
    if (!el) return;
    try {
      const doc = el.contentDocument;
      const root = doc?.getElementById("lm-body-root") ?? doc?.body;
      if (!doc || !root) return;

      resizeObserverRef.current?.disconnect();
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => syncHeight());
        ro.observe(root);
        resizeObserverRef.current = ro;
      }

      const imgs = Array.from(doc.querySelectorAll("img"));
      for (const img of imgs) {
        if (!img.complete) {
          img.addEventListener("load", syncHeight, { once: true });
          img.addEventListener("error", syncHeight, { once: true });
        }
      }
    } catch {
      // ignore if sandbox restricts
    }
  };

  useEffect(() => {
    return () => {
      resizeObserverRef.current?.disconnect();
    };
  }, []);

  if (combinedBodyHtml !== null) {
    return (
      <div className="space-y-2">
        {totalBlocked > 0 && !showRemoteImages && (
          <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
              Remote images are hidden for your privacy ({totalBlocked})
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={() => setShowRemoteImages(true)}
            >
              <Eye className="h-3 w-3" />
              Show images
            </Button>
          </div>
        )}

        <div className="overflow-hidden rounded-md border bg-white">
          <iframe
            ref={iframeRef}
            title="Email content"
            sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            srcDoc={buildSrcDoc(combinedBodyHtml, textScale)}
            onLoad={handleIframeLoad}
            style={{ height: `${iframeHeight}px` }}
            className="block w-full border-0 bg-white"
          />
        </div>

        {htmlSplit?.quotedHtml && (
          <div>
            <button
              type="button"
              onClick={() => setShowQuoted((v) => !v)}
              title={showQuoted ? "Hide quoted text" : "Show trimmed content"}
              className="inline-flex items-center rounded border bg-muted px-2 py-0.5 text-xs font-semibold tracking-widest text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              •••
            </button>
          </div>
        )}
      </div>
    );
  }

  if (textSplit) {
    return (
      <div className="space-y-2 text-sm leading-relaxed">
        <pre
          className="whitespace-pre-wrap font-sans text-foreground"
          style={{ fontSize: `${Math.round(14 * textScale)}px` }}
        >
          {textSplit.mainText}
        </pre>

        {textSplit.quotedText && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShowQuoted((v) => !v)}
              title={showQuoted ? "Hide quoted text" : "Show trimmed content"}
              className="inline-flex items-center rounded border bg-muted px-2 py-0.5 text-xs font-semibold tracking-widest text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              •••
            </button>
            {showQuoted && (
              <pre className="whitespace-pre-wrap border-l-2 border-border pl-3 font-sans text-xs text-muted-foreground">
                {textSplit.quotedText}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <p className="text-xs italic text-muted-foreground">
      (This message has no readable text or HTML body.)
    </p>
  );
}
