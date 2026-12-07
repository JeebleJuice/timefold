import { describe, expect, it } from "vitest";
import { parsePatch } from "./diff";

describe("patch parser", () => {
  it("tracks old and new line numbers through a hunk", () => {
    const lines = parsePatch("@@ -10,3 +10,4 @@\n same\n-old\n+new\n+extra");
    expect(lines[1]).toMatchObject({ kind: "context", oldLine: 10, newLine: 10 });
    expect(lines[2]).toMatchObject({ kind: "remove", oldLine: 11 });
    expect(lines[2].newLine).toBeUndefined();
    expect(lines[3]).toMatchObject({ kind: "add", newLine: 11 });
    expect(lines[3].oldLine).toBeUndefined();
    expect(lines[4]).toMatchObject({ kind: "add", newLine: 12 });
  });
});
