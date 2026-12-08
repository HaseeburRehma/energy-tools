import { describe, expect, it } from "vitest";
import { cell, toCsv } from "../src/lib/download";

describe("CSV export", () => {
  it("neutralises spreadsheet formulas and quotes separators", () => {
    expect(cell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(cell("+1")).toBe("'+1");
    expect(cell(-3.5)).toBe("-3.5");
    expect(cell("a,b")).toBe('"a,b"');
    expect(cell(NaN)).toBe("");
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe("a,b\n1,x\n");
  });
});
