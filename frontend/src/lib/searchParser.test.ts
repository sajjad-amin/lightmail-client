import { describe, expect, it } from "vitest";
import { formatSearchQuery, parseSearchQuery } from "./searchParser";

describe("searchParser", () => {
  it("parses Gmail-style operators including quoted values and free text", () => {
    const parsed = parseSearchQuery(
      'from:alice subject:"test mail" has:attachment larger:5M after:2026-11-01 is:starred in:all hello world'
    );

    expect(parsed).toEqual({
      q: "hello world",
      from: "alice",
      subject: "test mail",
      hasAttachment: true,
      minSize: 5 * 1024 * 1024,
      after: "2026-11-01",
      starredOnly: true,
      scope: "all",
    });
  });

  it("parses smaller, before, to, is:unread and is:read", () => {
    const parsed = parseSearchQuery(
      "to:bob@example.com smaller:500K before:2026-12-01 is:unread"
    );
    expect(parsed).toEqual({
      q: "",
      to: "bob@example.com",
      maxSize: 500 * 1024,
      before: "2026-12-01",
      unreadOnly: true,
      readOnly: false,
    });

    const readParsed = parseSearchQuery("is:read in:anywhere");
    expect(readParsed.readOnly).toBe(true);
    expect(readParsed.scope).toBe("all");
  });

  it("formats structured filters back into a clean Gmail-style query string", () => {
    const formatted = formatSearchQuery({
      q: "hello world",
      from: "alice",
      subject: "test mail",
      hasAttachment: true,
      minSize: 5 * 1024 * 1024,
      after: "2026-11-01",
      starredOnly: true,
      scope: "all",
    });

    expect(formatted).toBe(
      'from:alice subject:"test mail" has:attachment is:starred larger:5M after:2026-11-01 in:all hello world'
    );
    expect(parseSearchQuery(formatted)).toEqual({
      q: "hello world",
      from: "alice",
      subject: "test mail",
      hasAttachment: true,
      minSize: 5 * 1024 * 1024,
      after: "2026-11-01",
      starredOnly: true,
      scope: "all",
    });
  });
});
