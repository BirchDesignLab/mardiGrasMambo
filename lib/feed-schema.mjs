const ref = (name) => ({ $ref: "#/$defs/" + name });
const array = (items) => ({ type: "array", items });
// A reader with an earlier v1 schema must still accept newly published fields.
const object = (properties) => ({ type: "object", required: Object.keys(properties), properties });
const nullable = (rule) => ({ ...rule, type: [rule.type, "null"] });
// An object rule with more properties that a reader may not require (added after v1).
const optional = (rule, extra) => ({ ...rule, properties: { ...rule.properties, ...extra } });
const string = { type: "string" };
const text = { type: "string", pattern: "\\S" };
const url = { type: "string", pattern: "^https://[^\\s/]+" };
const number = { type: "number" };
const season = { type: "string", pattern: "^[0-9]{4}$" };
const date = { type: "string", format: "date" };
const review = { enum: ["unreviewed", "developer-reviewed"] };
const sources = array(ref("source"));
const position = { ...array(number), minItems: 2 };
const line = { ...array(position), minItems: 2 };
const ring = { ...array(position), minItems: 4 };
const polygon = array(ring);
const geometry = (type, coordinates) => object({ type: { const: type }, coordinates });
const dialect = "https://json-schema.org/draft/2020-12/schema";

export const feedSchema = {
  $schema: dialect,
  ...object({
    feed: { const: "v1" },
    generated: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]+)?Z$" },
    attribution: text, license: object({ name: text, url }), source: url, docs: url,
  }),
  oneOf: ["regions", "events", "collection", "schema"].map(ref),
  $defs: {
    regions: object({
      // `state` (the region's postal code) came after v1 was published, so a reader may not require it.
      regions: array(optional(object({ id: text, slug: text, name: text, timeZone: text, page: url, events: url, routes: url, closures: url, calendar: url }), { state: text })),
    }),
    events: object({ region: object({ id: text, name: text }), seasons: array(season), events: array(ref("event")) }),
    event: object({
      id: text, was: array(text), kind: text, shape: text, name: text, place: text, counties: array(text),
      organiser: nullable(object({ id: text, name: text })), tags: array(text), page: url,
      route: nullable(object({
        group: text, status: { enum: ["map-seen", "image-reported", "text"] }, review: { enum: [...review.enum, null] },
      })),
      retired: nullable(object({ since: season, note: text, sources, checked: date })),
      occurrences: array(ref("occurrence")),
    }),
    occurrence: object({
      key: nullable(text), season, date: nullable(date),
      time: nullable({ type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" }), timeIsUsual: { type: "boolean" },
      evidence: { enum: ["confirmed", "reported", "expected"] },
      state: { enum: ["scheduled", "cancelled", "moved", "postponed", "not-held"] },
      movedFrom: nullable(date), sources, checked: nullable(date),
    }),
    source: object({ name: text, url }),
    collection: object({
      type: { const: "FeatureCollection" },
      features: array(object({
        type: { const: "Feature" }, geometry: ref("geometry"),
        properties: { oneOf: [ref("route"), ref("closure")] },
      })),
    }),
    route: object({
      group: text, review, year: { type: "integer" }, lengthMiles: number,
      legs: array(object({ along: string, to: string, lengthMiles: number })),
    }),
    closure: object({
      notice: text, title: text, season, evidence: { enum: ["confirmed", "reported"] }, sources, checked: date,
    }),
    geometry: {
      oneOf: [
        geometry("Point", position), geometry("MultiPoint", array(position)),
        geometry("LineString", line), geometry("MultiLineString", array(line)),
        geometry("Polygon", polygon), geometry("MultiPolygon", array(polygon)),
        object({ type: { const: "GeometryCollection" }, geometries: array(ref("geometry")) }),
      ],
    },
    schema: object({ $schema: { const: dialect }, $defs: { type: "object" }, oneOf: array({ type: "object" }) }),
  },
};
