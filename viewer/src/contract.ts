// The observer event contract in the browser: the same checks as eridu/contract.py, against the same schema file.
// An event that fails is never skipped quietly: the viewer shows a red banner (docs/viewer-design.md, section E).

import schema from "../../schemas/events.schema.json";

type Rule = {
  type?: string | string[];
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, Rule>;
  additionalProperties?: boolean;
  items?: Rule;
  minimum?: number;
};

const SCHEMA = schema as unknown as { contract: number; envelope: Rule; types: Record<string, Rule> };

function isKind(value: unknown, kind: string): boolean {
  switch (kind) {
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    case "array":
      return Array.isArray(value);
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value);
    default:
      return false;
  }
}

export function check(value: unknown, rule: Rule, where: string, closed = false): string[] {
  const kinds = rule.type === undefined ? undefined : Array.isArray(rule.type) ? rule.type : [rule.type];
  if (kinds && !kinds.some((k) => isKind(value, k))) return [`${where}: expected ${kinds.join("|")}`];
  const errors: string[] = [];
  if (rule.enum && !rule.enum.some((v) => v === value)) errors.push(`${where}: ${JSON.stringify(value)} is not allowed`);
  if (rule.minimum !== undefined && typeof value === "number" && value < rule.minimum)
    errors.push(`${where}: ${value} is below ${rule.minimum}`);
  if (isKind(value, "object") && (rule.properties || rule.required)) {
    const obj = value as Record<string, unknown>;
    const props = rule.properties ?? {};
    for (const k of rule.required ?? []) if (!(k in obj)) errors.push(`${where}: missing ${k}`);
    if (closed || rule.additionalProperties === false)
      for (const k of Object.keys(obj)) if (!(k in props)) errors.push(`${where}: unexpected field ${k}`);
    for (const [k, sub] of Object.entries(props)) if (k in obj) errors.push(...check(obj[k], sub, `${where}.${k}`));
  }
  if (Array.isArray(value) && rule.items) value.forEach((item, i) => errors.push(...check(item, rule.items!, `${where}[${i}]`)));
  return errors;
}

export function validate(event: unknown): string[] {
  const errors = check(event, SCHEMA.envelope, "event");
  if (errors.length) return errors;
  const e = event as { type: string; data: unknown };
  if (!Object.hasOwn(SCHEMA.types, e.type)) return [`event: unknown type ${JSON.stringify(e.type)}`];
  const rule = SCHEMA.types[e.type]!;
  return check(e.data, rule, `${e.type}.data`, true);
}

export const CONTRACT_VERSION = SCHEMA.contract;
