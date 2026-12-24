export function fillTemplate(body: string, vars: Partial<Record<string, string | null | undefined>>) {
  return body.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (_, key: string) => (vars[key] ? String(vars[key]) : ""));
}
