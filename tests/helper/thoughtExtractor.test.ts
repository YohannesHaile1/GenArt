import { describe, it, expect } from "vitest";
import { ThoughtExtractor } from "../../helper/thoughtExtractor";

const json = '{"stage":"compose","thought":"Too smooth. \\"Dreams\\" aren\\u2019t\\nsmooth.","ops":[]}';
const want = 'Too smooth. "Dreams" aren’t\nsmooth.';

describe("ThoughtExtractor", () => {
  it("whole", () => {
    const x = new ThoughtExtractor();
    expect(x.push(json)).toBe(want);
    expect(x.done).toBe(true);
    expect(x.push("more")).toBe("");
  });
  it("one char at a time", () => {
    const x = new ThoughtExtractor();
    let out = "";
    for (const c of json) out += x.push(c);
    expect(out).toBe(want);
    expect(x.done).toBe(true);
  });
  it("split at every index", () => {
    for (let i = 0; i <= json.length; i++) {
      const x = new ThoughtExtractor();
      const out = x.push(json.slice(0, i)) + x.push(json.slice(i));
      expect(out).toBe(want);
    }
  });
  it("ignores nested thought keys after top-level one", () => {
    const x = new ThoughtExtractor();
    const out = x.push('{"thought":"hi","ops":[{"params":{"thought":"no"}}]}');
    expect(out).toBe("hi");
  });
  it("ignores nested thought key before top-level one", () => {
    const x = new ThoughtExtractor();
    const out = x.push('{"ops":[{"thought":"no"}],"x":"thought","thought":"yes"}');
    expect(out).toBe("yes");
  });
  it("no thought key", () => {
    const x = new ThoughtExtractor();
    expect(x.push('{"stage":"compose","ops":[]}')).toBe("");
    expect(x.done).toBe(false);
  });
  it("surrogate pair escapes", () => {
    const x = new ThoughtExtractor();
    expect(x.push('{"thought":"\\ud83d\\ude00 \\\\ \\/"}')).toBe("😀 \\ /");
  });
});
