import { describe, expect, it } from "vitest";
import { sanitizeEmailHtml } from "./EmailBodyFrame";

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
});
