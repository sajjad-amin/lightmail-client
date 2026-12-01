export interface ParsedSearchQuery {
  q: string;
  from?: string;
  to?: string;
  subject?: string;
  before?: string;
  after?: string;
  hasAttachment?: boolean;
  unreadOnly?: boolean;
  readOnly?: boolean;
  starredOnly?: boolean;
  minSize?: number;
  maxSize?: number;
  scope?: "mailbox" | "all";
}

function tokenizeSearch(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (/\s/.test(ch) && !inQuotes) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function unquote(val: string): string {
  const trimmed = val.trim();
  if (
    trimmed.length >= 2 &&
    trimmed.startsWith('"') &&
    trimmed.endsWith('"')
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseSizeToken(raw: string): number | undefined {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*([kmg]?)(?:b)?$/i);
  if (!m) return undefined;
  const num = Number.parseFloat(m[1]);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const unit = m[2].toLowerCase();
  const mult =
    unit === "g"
      ? 1024 * 1024 * 1024
      : unit === "m"
        ? 1024 * 1024
        : unit === "k"
          ? 1024
          : 1;
  return Math.round(num * mult);
}

function formatSizeToken(bytes: number): string {
  if (bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0) {
    return `${bytes / (1024 * 1024)}M`;
  }
  if (bytes >= 1024 && bytes % 1024 === 0) {
    return `${bytes / 1024}K`;
  }
  if (bytes >= 1024 * 1024) {
    return `${Math.round((bytes / (1024 * 1024)) * 10) / 10}M`;
  }
  return String(bytes);
}

function formatQuotedValue(val: string): string {
  const trimmed = val.trim();
  if (/\s/.test(trimmed)) {
    return `"${trimmed.replace(/"/g, "")}"`;
  }
  return trimmed;
}

export function parseSearchQuery(rawInput: string): ParsedSearchQuery {
  const tokens = tokenizeSearch(rawInput.trim());
  const result: ParsedSearchQuery = { q: "" };
  const freeText: string[] = [];

  for (const token of tokens) {
    const colonIdx = token.indexOf(":");
    if (colonIdx <= 0) {
      freeText.push(token);
      continue;
    }

    const key = token.slice(0, colonIdx).toLowerCase();
    const rawVal = token.slice(colonIdx + 1);
    const val = unquote(rawVal);

    if (!val) {
      freeText.push(token);
      continue;
    }

    switch (key) {
      case "from":
        result.from = val;
        break;
      case "to":
        result.to = val;
        break;
      case "subject":
        result.subject = val;
        break;
      case "before":
        if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          result.before = val;
        } else {
          freeText.push(token);
        }
        break;
      case "after":
        if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          result.after = val;
        } else {
          freeText.push(token);
        }
        break;
      case "has":
        if (val.toLowerCase() === "attachment" || val.toLowerCase() === "attachments") {
          result.hasAttachment = true;
        } else {
          freeText.push(token);
        }
        break;
      case "is": {
        const lower = val.toLowerCase();
        if (lower === "unread") {
          result.unreadOnly = true;
          result.readOnly = false;
        } else if (lower === "read") {
          result.readOnly = true;
          result.unreadOnly = false;
        } else if (lower === "starred") {
          result.starredOnly = true;
        } else {
          freeText.push(token);
        }
        break;
      }
      case "larger": {
        const bytes = parseSizeToken(val);
        if (bytes !== undefined) {
          result.minSize = bytes;
        } else {
          freeText.push(token);
        }
        break;
      }
      case "smaller": {
        const bytes = parseSizeToken(val);
        if (bytes !== undefined) {
          result.maxSize = bytes;
        } else {
          freeText.push(token);
        }
        break;
      }
      case "in": {
        const lower = val.toLowerCase();
        if (lower === "all" || lower === "anywhere") {
          result.scope = "all";
        } else {
          freeText.push(token);
        }
        break;
      }
      default:
        freeText.push(token);
        break;
    }
  }

  result.q = freeText.join(" ");
  return result;
}

export function formatSearchQuery(filters: ParsedSearchQuery): string {
  const parts: string[] = [];

  if (filters.from?.trim()) parts.push(`from:${formatQuotedValue(filters.from)}`);
  if (filters.to?.trim()) parts.push(`to:${formatQuotedValue(filters.to)}`);
  if (filters.subject?.trim()) {
    parts.push(`subject:${formatQuotedValue(filters.subject)}`);
  }
  if (filters.hasAttachment) parts.push("has:attachment");
  if (filters.unreadOnly) parts.push("is:unread");
  else if (filters.readOnly) parts.push("is:read");
  if (filters.starredOnly) parts.push("is:starred");
  if (filters.minSize && filters.minSize > 0) {
    parts.push(`larger:${formatSizeToken(filters.minSize)}`);
  }
  if (filters.maxSize && filters.maxSize > 0) {
    parts.push(`smaller:${formatSizeToken(filters.maxSize)}`);
  }
  if (filters.after?.trim()) parts.push(`after:${filters.after.trim()}`);
  if (filters.before?.trim()) parts.push(`before:${filters.before.trim()}`);
  if (filters.scope === "all") parts.push("in:all");
  if (filters.q?.trim()) parts.push(filters.q.trim());

  return parts.join(" ");
}

export function hasActiveSearchFilters(parsed: ParsedSearchQuery): boolean {
  return Boolean(
    parsed.q.trim() ||
      parsed.from ||
      parsed.to ||
      parsed.subject ||
      parsed.before ||
      parsed.after ||
      parsed.hasAttachment ||
      parsed.unreadOnly ||
      parsed.readOnly ||
      parsed.starredOnly ||
      parsed.minSize ||
      parsed.maxSize ||
      parsed.scope === "all"
  );
}
