import { describe, expect, it } from "vitest";
import { fillTemplate } from "./templateVars";

describe("fillTemplate", () => {
  it("fills known names and leaves unknown blanks", () => {
    expect(fillTemplate("Hi {{firstName}} at {{company}}. {{missing}}", { firstName: "Ada", company: "Dock" })).toBe("Hi Ada at Dock. ");
  });

  it("returns the body when there are no chips", () => {
    expect(fillTemplate("Plain note", {})).toBe("Plain note");
  });
});
