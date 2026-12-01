export interface SplitHtmlResult {
  mainHtml: string;
  quotedHtml: string | null;
}

export interface SplitTextResult {
  mainText: string;
  quotedText: string | null;
}

const QUOTE_SELECTORS = [
  ".gmail_quote_container",
  ".gmail_quote",
  ".gmail_extra",
  'blockquote[type="cite"]',
  ".yahoo_quoted",
  "#divRplyFwdMsg",
  "#appendonsend",
].join(", ");

/**
 * Splits an HTML email body into the new message content (`mainHtml`) and
 * collapsed reply history (`quotedHtml`) using DOM inspection.
 */
export function splitHtmlQuote(html: string): SplitHtmlResult {
  if (!html || !html.trim()) {
    return { mainHtml: html, quotedHtml: null };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const body = doc.body;
  if (!body) {
    return { mainHtml: html, quotedHtml: null };
  }

  // 1. Check known client quote containers first
  const knownMatch = body.querySelector(QUOTE_SELECTORS);
  if (knownMatch) {
    // If Outlook #appendonsend or #divRplyFwdMsg, everything from this marker onward is quoted
    if (knownMatch.id === "appendonsend" || knownMatch.id === "divRplyFwdMsg") {
      return extractFromMarkerToEnd(body, knownMatch, doc);
    }

    // If .gmail_quote is preceded immediately by a .gmail_attr ("On ... wrote:") or inside .gmail_quote_container
    const quotedContainer = doc.createElement("div");
    const cloned = knownMatch.cloneNode(true);
    quotedContainer.appendChild(cloned);
    knownMatch.remove();

    const mainHtml = body.innerHTML.trim();
    const quotedHtml = quotedContainer.innerHTML.trim();
    if (!mainHtml) {
      // Never hide the entire message if there's no main content above the quote
      return { mainHtml: html, quotedHtml: null };
    }
    return { mainHtml, quotedHtml: quotedHtml || null };
  }

  // 2. Check Outlook-style border-top divider followed by From:/Sent: header block
  const borderDivs = Array.from(body.querySelectorAll("div[style]"));
  for (const div of borderDivs) {
    const style = (div.getAttribute("style") || "").toLowerCase();
    if (style.includes("border-top") && /from\s*:/i.test(div.textContent || "")) {
      return extractFromMarkerToEnd(body, div, doc);
    }
  }

  // 3. Fallback: trailing <blockquote> preceded by "On ... wrote:" text
  const blockquotes = Array.from(body.querySelectorAll("blockquote"));
  if (blockquotes.length > 0) {
    const lastBq = blockquotes[blockquotes.length - 1];
    const prev = lastBq.previousElementSibling;
    const prevText = (prev?.textContent || "").trim();
    const looksLikeAttribution =
      /^on\s+.+wrote:\s*$/i.test(prevText) || /wrote:\s*$/i.test(prevText);

    if (looksLikeAttribution) {
      const quotedContainer = doc.createElement("div");
      if (prev) {
        quotedContainer.appendChild(prev.cloneNode(true));
        prev.remove();
      }
      quotedContainer.appendChild(lastBq.cloneNode(true));
      lastBq.remove();

      const mainHtml = body.innerHTML.trim();
      const quotedHtml = quotedContainer.innerHTML.trim();
      if (mainHtml && quotedHtml) {
        return { mainHtml, quotedHtml };
      }
    }
  }

  return { mainHtml: html, quotedHtml: null };
}

function extractFromMarkerToEnd(
  body: HTMLElement,
  marker: Element,
  doc: Document
): SplitHtmlResult {
  // Walk up to direct child of body if nested shallowly
  let topNode: Node = marker;
  while (topNode.parentNode && topNode.parentNode !== body) {
    topNode = topNode.parentNode;
  }

  const quotedContainer = doc.createElement("div");
  let cur: Node | null = topNode;
  const toRemove: Node[] = [];
  while (cur) {
    quotedContainer.appendChild(cur.cloneNode(true));
    toRemove.push(cur);
    cur = cur.nextSibling;
  }
  for (const n of toRemove) {
    n.parentNode?.removeChild(n);
  }

  const mainHtml = body.innerHTML.trim();
  const quotedHtml = quotedContainer.innerHTML.trim();
  if (!mainHtml) {
    return { mainHtml: body.innerHTML, quotedHtml: null };
  }
  return { mainHtml, quotedHtml: quotedHtml || null };
}

/**
 * Splits a plain-text email body into main text and collapsed quote history.
 */
export function splitPlainTextQuote(text: string): SplitTextResult {
  if (!text || !text.trim()) {
    return { mainText: text, quotedText: null };
  }

  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();

    // "On <date>, <person> wrote:" followed by '>' lines
    if (
      /^on\s+.+wrote:\s*$/i.test(trimmed) &&
      i + 1 < lines.length &&
      lines.slice(i + 1).some((l) => l.trimStart().startsWith(">"))
    ) {
      const mainText = lines.slice(0, i).join("\n").trimEnd();
      const quotedText = lines.slice(i).join("\n").trim();
      if (mainText) {
        return { mainText, quotedText };
      }
    }

    // "-----Original Message-----"
    if (/^-{2,}\s*original message\s*-{2,}$/i.test(trimmed)) {
      const mainText = lines.slice(0, i).join("\n").trimEnd();
      const quotedText = lines.slice(i).join("\n").trim();
      if (mainText) {
        return { mainText, quotedText };
      }
    }
  }

  // Trailing block of '>' lines
  let firstTrailingQuote = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = lines[i].trim();
    if (t.startsWith(">") || t === "") {
      if (t.startsWith(">")) {
        firstTrailingQuote = i;
      }
    } else {
      break;
    }
  }

  if (firstTrailingQuote > 0) {
    const mainText = lines.slice(0, firstTrailingQuote).join("\n").trimEnd();
    const quotedText = lines.slice(firstTrailingQuote).join("\n").trim();
    if (mainText && quotedText) {
      return { mainText, quotedText };
    }
  }

  return { mainText: text, quotedText: null };
}
