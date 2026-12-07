export type PatchLineKind = "add" | "remove" | "context" | "hunk" | "meta";

export interface PatchLine {
  text: string;
  kind: PatchLineKind;
  oldLine?: number;
  newLine?: number;
}

export function parsePatch(patch: string): PatchLine[] {
  let oldLine: number | undefined;
  let newLine: number | undefined;
  return patch.split("\n").map((text) => {
    const hunk = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      return { text, kind: "hunk" };
    }
    if (text.startsWith("+") && !text.startsWith("+++")) {
      const line = { text, kind: "add" as const, newLine };
      if (newLine !== undefined) newLine += 1;
      return line;
    }
    if (text.startsWith("-") && !text.startsWith("---")) {
      const line = { text, kind: "remove" as const, oldLine };
      if (oldLine !== undefined) oldLine += 1;
      return line;
    }
    if (text.startsWith(" ") && oldLine !== undefined && newLine !== undefined) {
      const line = { text, kind: "context" as const, oldLine, newLine };
      oldLine += 1;
      newLine += 1;
      return line;
    }
    return { text, kind: "meta" };
  });
}
