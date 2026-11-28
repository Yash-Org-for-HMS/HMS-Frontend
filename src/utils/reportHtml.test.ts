import { describe, it, expect } from "vitest";
import { isHtml, toEditorHtml, textOf, editorValue } from "./reportHtml";

describe("radiology report text - formatted and older plain text side by side", () => {
  it("opens an old plain-text report as paragraphs, escaped", () => {
    expect(isHtml("Liver normal.\nNo free fluid")).toBe(false);
    expect(toEditorHtml("Liver normal.\nNo free fluid")).toBe("<p>Liver normal.</p><p>No free fluid</p>");
    expect(toEditorHtml("size < 2 cm & stable")).toBe("<p>size &lt; 2 cm &amp; stable</p>");
    expect(toEditorHtml(null)).toBe("");
  });

  it("leaves a formatted report as written", () => {
    const html = "<p><strong>Liver:</strong> normal</p>";
    expect(isHtml(html)).toBe(true);
    expect(toEditorHtml(html)).toBe(html);
  });

  it("reads the words for previews, and an emptied editor as nothing written", () => {
    expect(textOf("<h3>USG</h3><p>Liver&nbsp;normal &amp; fine</p><ul><li>No fluid</li></ul>")).toBe("USG Liver normal & fine No fluid");
    expect(textOf("plain text")).toBe("plain text");
    expect(editorValue("<p></p>")).toBe("");
    expect(editorValue("<p> </p><p></p>")).toBe("");
    expect(editorValue("<p>x</p>")).toBe("<p>x</p>");
  });
});
