import { describe, expect, it } from "vitest";
import { clean, DEFAULTS, num } from "../src/lib/solar/saved";

const EX = Array.from({ length: 12 }, (_, i) => String(100 + i));

describe("saved solar entries", () => {
  it("nothing stored gives the defaults and the example months", () => {
    expect(clean(null, EX)).toEqual({ ...DEFAULTS, months: EX });
    expect(clean("garbage", EX).months).toEqual(EX);
  });
  it("keeps valid entries", () => {
    const s = { ...DEFAULTS, months: EX.map((m) => m + "0"), lang: "ur", outage: [1, 2], rate: 0.15, cRule: "full", prot: true, feeder: "6404|BANNI" };
    expect(clean(s, EX)).toEqual(s);
  });
  it("drops each bad field on its own", () => {
    const s = clean({ lang: "fr", outage: [3, 99], months: ["1"], rate: 0.2, kw: { a: 1 }, prot: "yes", cRule: "x", exportRate: "12", feeder: 5 }, EX);
    expect(s.lang).toBe("en");
    expect(s.outage).toEqual(DEFAULTS.outage);
    expect(s.months).toEqual(EX);
    expect(s.rate).toBe(0.1);
    expect(s.kw).toBe(DEFAULTS.kw);
    expect(s.prot).toBe(false);
    expect(s.cRule).toBe("schedule");
    expect(s.exportRate).toBe("12");
    expect(s.feeder).toBeNull();
  });
  it("sorts and de-duplicates outage hours, and refuses oversized text", () => {
    expect(clean({ outage: [21, 3, 3, 9] }, EX).outage).toEqual([3, 9, 21]);
    expect(clean({ kw: "9".repeat(50) }, EX).kw).toBe(DEFAULTS.kw);
  });
  it("reads numbers with thousands commas; empty or text is not a number", () => {
    expect(num("165,000")).toBe(165000);
    expect(num(" 4.5 ")).toBe(4.5);
    expect(num("")).toBeNaN();
    expect(num("abc")).toBeNaN();
    expect(num("1e400")).toBeNaN();
  });
});
