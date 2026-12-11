// The one layout for the data files: JSON.stringify(value, null, 2), except that an array of
// scalars goes on one line when that line, indent, key and comma included, fits in 100 columns.
const WIDTH = 100;

const isScalar = (v) => v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";

export function formatJson(value) {
  return write(value, "", 0) + "\n";
}

// `taken` is how many columns the line holds besides the value: indent, key and a trailing comma.
function write(value, indent, taken) {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every(isScalar)) {
      const one = `[${value.map((v) => JSON.stringify(v)).join(", ")}]`;
      if (taken + one.length <= WIDTH) return one;
    }
    const inner = indent + "  ";
    const items = value.map((v, i) => inner + write(v === undefined ? null : v, inner, inner.length + (i < value.length - 1 ? 1 : 0)));
    return `[\n${items.join(",\n")}\n${indent}]`;
  }
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined);
    if (keys.length === 0) return "{}";
    const inner = indent + "  ";
    const items = keys.map((k, i) => {
      const lead = `${inner}${JSON.stringify(k)}: `;
      return lead + write(value[k], inner, lead.length + (i < keys.length - 1 ? 1 : 0));
    });
    return `{\n${items.join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}
