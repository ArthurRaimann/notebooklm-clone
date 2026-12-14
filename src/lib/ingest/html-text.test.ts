import { describe, expect, it } from "vitest";
import { htmlToText } from "./html-text";

describe("htmlToText", () => {
  it("joins hard-wrapped source lines and keeps <br><br> paragraphs", () => {
    const html = `<font>September 2026<br><br>One of the most useful heuristics I
have when doing office hours
with startups is to ask.<br><br>Second paragraph.</font>`;
    expect(htmlToText(html)).toBe(
      "September 2026\n\nOne of the most useful heuristics I have when doing office hours with startups is to ask.\n\nSecond paragraph.",
    );
  });

  it("separates block elements and decodes entities", () => {
    expect(htmlToText("<h1>Title</h1><p>A &amp; B</p><ul><li>one</li><li>two</li></ul>")).toBe(
      "Title\n\nA & B\n\none\n\ntwo",
    );
  });

  it("keeps line breaks inside <pre>", () => {
    expect(htmlToText("<p>Code:</p><pre>a\n  b</pre>")).toBe("Code:\n\na\nb");
  });
});
