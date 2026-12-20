type StrKind = "key" | "thought" | "other";

/** Incrementally decodes the first top-level "thought" string value from streamed JSON text. */
export class ThoughtExtractor {
  done = false;
  private depth = 0;
  private inString = false;
  private esc = false;
  private uni: string | null = null;
  private kind: StrKind = "other";
  private keyBuf = "";
  private lastKey = "";
  private expectKey = false;
  private afterColon = false;

  push(chunk: string): string {
    if (this.done) return "";
    let out = "";
    for (let i = 0; i < chunk.length && !this.done; i++) {
      const ch = chunk[i] as string;
      if (this.inString) {
        out += this.inStr(ch);
        continue;
      }
      switch (ch) {
        case '"':
          this.inString = true;
          if (this.depth === 1 && this.expectKey) {
            this.kind = "key";
            this.keyBuf = "";
          } else if (this.depth === 1 && this.afterColon && this.lastKey === "thought") {
            this.kind = "thought";
          } else this.kind = "other";
          break;
        case "{":
        case "[":
          this.depth++;
          this.afterColon = false;
          this.expectKey = this.depth === 1 && ch === "{";
          break;
        case "}":
        case "]":
          this.depth--;
          this.afterColon = false;
          this.expectKey = false;
          break;
        case ":":
          if (this.depth === 1) {
            this.afterColon = true;
            this.expectKey = false;
          }
          break;
        case ",":
          if (this.depth === 1) {
            this.expectKey = true;
            this.afterColon = false;
          }
          break;
      }
    }
    return out;
  }

  private emit(c: string): string {
    if (this.kind === "key") {
      this.keyBuf += c;
      return "";
    }
    return this.kind === "thought" ? c : "";
  }

  private inStr(ch: string): string {
    if (this.uni !== null) {
      this.uni += ch;
      if (this.uni.length === 4) {
        const code = parseInt(this.uni, 16);
        this.uni = null;
        return this.emit(Number.isNaN(code) ? "" : String.fromCharCode(code));
      }
      return "";
    }
    if (this.esc) {
      this.esc = false;
      switch (ch) {
        case "n":
          return this.emit("\n");
        case "t":
          return this.emit("\t");
        case "r":
          return this.emit("\r");
        case "b":
          return this.emit("\b");
        case "f":
          return this.emit("\f");
        case "u":
          this.uni = "";
          return "";
        default:
          return this.emit(ch); // \" \\ \/
      }
    }
    if (ch === "\\") {
      this.esc = true;
      return "";
    }
    if (ch === '"') {
      this.inString = false;
      if (this.kind === "thought") this.done = true;
      else if (this.kind === "key") {
        this.lastKey = this.keyBuf;
        this.expectKey = false;
      }
      return "";
    }
    return this.emit(ch);
  }
}
