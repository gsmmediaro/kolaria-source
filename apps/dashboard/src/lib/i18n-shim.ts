// Minimal English-only stand-in for next-intl, reading from messages/en.json.
// Keeps upstream Notra code untouched apart from the import path.
// ponytail: ICU subset — {var} interpolation plus select/plural choice blocks.
import { createElement, Fragment, type ReactNode } from "react";

import en from "../../messages/en.json";

type Vars = Record<
  string,
  string | number | Date | ((chunks: ReactNode) => ReactNode)
>;

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

function lookup(path: string): JsonValue | undefined {
  let node: JsonValue | undefined = en as JsonValue;
  for (const part of path.split(".")) {
    if (node && typeof node === "object" && !Array.isArray(node)) {
      node = node[part];
    } else {
      return undefined;
    }
  }
  return node;
}

// {name, select|plural, key {text} ... other {text}} -> chosen branch text.
function resolveChoice(
  name: string,
  branches: string,
  vars: Vars | undefined
): string {
  const value = String(vars?.[name] ?? "");
  const re = /([=\w]+)\s*\{([^{}]*)\}/g;
  let fallback: string | undefined;
  for (const match of branches.matchAll(re)) {
    const key = match[1] ?? "";
    const text = match[2] ?? "";
    if (key === "other") {
      fallback = text;
    } else if (key === value || key === `=${value}`) {
      return text;
    }
  }
  return fallback ?? "";
}

export function renderTemplate(template: string, vars?: Vars): string {
  // choice blocks first (they contain the literal text with braces)
  let out = template.replace(
    /\{(\w+),\s*(select|plural),\s*((?:[^{}]|\{[^{}]*\})*)\}/g,
    (_m, name: string, _kind: string, branches: string) =>
      resolveChoice(name, branches, vars)
  );
  // simple {var}
  out = out.replace(/\{(\w+)\}/g, (_m, name: string) => {
    const v = vars?.[name];
    return v === undefined ? `{${name}}` : String(v);
  });
  return out;
}

type TFunction = {
  (key: string, vars?: Vars): string;
  rich: (key: string, vars?: Vars) => ReactNode;
};

export function useTranslations(namespace?: string): TFunction {
  const t = ((key: string, vars?: Vars): string => {
    const path = namespace ? `${namespace}.${key}` : key;
    const raw = lookup(path);
    if (typeof raw === "string") {
      return renderTemplate(raw, vars);
    }
    return key;
  }) as TFunction;

  // next-intl rich(): <tag>...</tag> segments map to vars[tag](inner)
  t.rich = (key: string, vars?: Vars): ReactNode => {
    const path = namespace ? `${namespace}.${key}` : key;
    const raw = lookup(path);
    if (typeof raw !== "string") {
      return key;
    }
    const parts: ReactNode[] = [];
    const tagRe = /<(\w+)>([\s\S]*?)<\/\1>/g;
    let last = 0;
    for (const m of raw.matchAll(tagRe)) {
      if (m.index > last) {
        parts.push(renderTemplate(raw.slice(last, m.index), vars));
      }
      const fn = vars?.[m[1] ?? ""];
      const inner = renderTemplate(m[2] ?? "", vars);
      parts.push(typeof fn === "function" ? fn(inner) : inner);
      last = m.index + m[0].length;
    }
    if (last < raw.length) {
      parts.push(renderTemplate(raw.slice(last), vars));
    }
    return createElement(Fragment, null, ...parts);
  };

  return t;
}

export function useLocale(): string {
  return "en";
}

// next-intl/server compat
export async function getTranslations(namespace?: string) {
  return useTranslations(namespace);
}
