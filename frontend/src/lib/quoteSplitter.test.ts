import { describe, expect, it } from "vitest";
import { splitHtmlQuote, splitPlainTextQuote } from "./quoteSplitter";

describe("splitHtmlQuote", () => {
  it("isolates Gmail .gmail_quote_container / .gmail_quote", () => {
    const html = `
      <div dir="ltr">Sounds great, let's ship it!</div>
      <div class="gmail_quote gmail_quote_container">
        <div class="gmail_attr">On Mon, Dec 1, 2026 at 1:00 AM Alice wrote:</div>
        <blockquote class="gmail_quote">Can we ship today?</blockquote>
      </div>
    `;
    const res = splitHtmlQuote(html);
    expect(res.mainHtml).toContain("Sounds great, let's ship it!");
    expect(res.mainHtml).not.toContain("Can we ship today?");
    expect(res.quotedHtml).toContain("Can we ship today?");
  });

  it("isolates Apple Mail blockquote[type='cite']", () => {
    const html = `
      <div>Here is my reply.</div>
      <div>On Dec 1, 2026, Bob wrote:</div>
      <blockquote type="cite"><div>Original message body</div></blockquote>
    `;
    const res = splitHtmlQuote(html);
    expect(res.mainHtml).toContain("Here is my reply.");
    expect(res.mainHtml).not.toContain("Original message body");
    expect(res.quotedHtml).toContain("Original message body");
  });

  it("isolates Outlook #divRplyFwdMsg / #appendonsend", () => {
    const html = `
      <div><p>Approved.</p></div>
      <div id="appendonsend"></div>
      <div id="divRplyFwdMsg"><p><b>From:</b> Alice</p><p>Please review</p></div>
    `;
    const res = splitHtmlQuote(html);
    expect(res.mainHtml).toContain("Approved.");
    expect(res.mainHtml).not.toContain("Please review");
    expect(res.quotedHtml).toContain("Please review");
  });

  it("returns null quotedHtml when there is no quote", () => {
    const html = "<p>Just a standalone message with <b>no quote</b>.</p>";
    const res = splitHtmlQuote(html);
    expect(res.mainHtml).toContain("Just a standalone message");
    expect(res.quotedHtml).toBeNull();
  });
});

describe("splitPlainTextQuote", () => {
  it("splits 'On ... wrote:' followed by '>' lines", () => {
    const text = [
      "Yes, I will be there at 3pm.",
      "",
      "On Mon, Dec 1, 2026, Alice <alice@example.com> wrote:",
      "> Are you joining the meeting?",
      "> Let me know.",
    ].join("\n");

    const res = splitPlainTextQuote(text);
    expect(res.mainText).toBe("Yes, I will be there at 3pm.");
    expect(res.quotedText).toContain("Are you joining the meeting?");
  });

  it("splits '-----Original Message-----' divider", () => {
    const text = [
      "Thanks for sending this over.",
      "",
      "-----Original Message-----",
      "From: Bob",
      "Previous body",
    ].join("\n");

    const res = splitPlainTextQuote(text);
    expect(res.mainText).toBe("Thanks for sending this over.");
    expect(res.quotedText).toContain("Previous body");
  });

  it("keeps standalone plain-text messages intact", () => {
    const text = "Hello,\n\nNothing quoted here.\n\nBest,\nAlex";
    const res = splitPlainTextQuote(text);
    expect(res.mainText).toBe(text);
    expect(res.quotedText).toBeNull();
  });
});
