import { describe, expect, it } from "vitest";
import { buildSrcDoc, sanitizeEmailHtml } from "./EmailBodyFrame";

describe("sanitizeEmailHtml", () => {
  it("blocks remote tracking via video poster, audio src, background //, and strips svg/math", () => {
    const html = [
      '<video poster="https://tracker.example/v.png" src="https://tracker.example/v.mp4"></video>',
      '<audio src="//tracker.example/a.mp3"></audio>',
      '<table background="//tracker.example/bg.png"><tr><td>Hi</td></tr></table>',
      '<svg><image href="https://tracker.example/svg.png" /></svg>',
      '<p>Safe text</p>',
    ].join("");

    const res = sanitizeEmailHtml(html, 0, [], false);
    expect(res.blockedImages).toBeGreaterThanOrEqual(4);
    expect(res.html).not.toContain("tracker.example");
    expect(res.html).not.toContain("<svg");
    expect(res.html).toContain("Safe text");
  });

  it("trims trailing empty br and whitespace-only blocks and wraps buildSrcDoc in #lm-body-root", () => {
    const res = sanitizeEmailHtml(
      "<p>Short message</p><br><div><br></div><p>&nbsp;</p>",
      0,
      [],
      false
    );
    expect(res.html).toBe("<p>Short message</p>");

    const doc = buildSrcDoc(res.html, 1);
    expect(doc).toContain('<div id="lm-body-root"><p>Short message</p></div>');
    expect(doc).toContain("#lm-body-root > :last-child { margin-bottom: 0; }");
  });
});
