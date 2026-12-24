import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function walk(value: unknown, path: string, hits: string[]) {
  if (typeof value === "string") {
    if (value.includes("—") || value.includes(" – ")) hits.push(`${path}: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${path}[${index}]`, hits));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`, hits);
  }
}

describe("customer copy", () => {
  it("keeps em dashes out of both locale files", () => {
    for (const file of ["client/locales/en/translation.json", "client/locales/es/translation.json"]) {
      const hits: string[] = [];
      walk(JSON.parse(readFileSync(file, "utf8")), file, hits);
      expect(hits).toEqual([]);
    }
  });
});
