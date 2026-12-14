import { isIso } from "./calendars/dates.mjs";

function hasType(value, type) {
  if (type === "integer") return Number.isInteger(value);
  if (type === "array") return Array.isArray(value);
  if (type === "null") return value === null;
  return typeof value === type && value !== null && !Array.isArray(value);
}

export function validate(schema, value, { strict = false } = {}) {
  function check(rule, v, path) {
    const errors = [];
    const add = (message) => errors.push(`${path} ${message}`);
    if (rule.$ref) {
      const target = rule.$ref.split("/").slice(1).reduce((s, key) => s?.[key], schema);
      if (!target) add(`unknown reference ${rule.$ref}`);
      else errors.push(...check(target, v, path));
    }
    if (rule.type && ![rule.type].flat().some((type) => hasType(v, type))) add(`expected ${rule.type}`);
    if (Object.hasOwn(rule, "const") && v !== rule.const) add(`expected ${rule.const}`);
    if (rule.enum && !rule.enum.includes(v)) add("is outside the allowed values");
    if (typeof v === "string") {
      if (rule.pattern && !new RegExp(rule.pattern).test(v)) add("does not match the pattern");
      if (rule.format === "date" && !isIso(v)) add("is not a date");
    }
    if (hasType(v, "object")) {
      for (const key of rule.required ?? []) if (!Object.hasOwn(v, key)) add(`missing ${key}`);
      for (const [key, child] of Object.entries(v)) {
        if (Object.hasOwn(rule.properties ?? {}, key)) errors.push(...check(rule.properties[key], child, path + "." + key));
        else if (rule.additionalProperties === false || (strict && rule.properties)) add(`unexpected ${key}`);
      }
    }
    if (Array.isArray(v)) {
      if (rule.minItems !== undefined && v.length < rule.minItems) add(`expected at least ${rule.minItems} items`);
      if (rule.items) v.forEach((item, i) => errors.push(...check(rule.items, item, `${path}[${i}]`)));
    }
    if (rule.oneOf && rule.oneOf.filter((option) => check(option, v, path).length === 0).length !== 1) {
      add("must match exactly one alternative");
    }
    return errors;
  }
  return check(schema, value, "$");
}
