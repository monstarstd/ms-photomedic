import { id } from "./id";
import { en } from "./en";

export type Lang = "id" | "en";

export function getDict(lang: Lang) {
  return lang === "id" ? id : en;
}

export function fmt(template: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce(
    (acc, [k, v]) => acc.replace(new RegExp(`\\{${k}\\}`, "g"), String(v)),
    template
  );
}
