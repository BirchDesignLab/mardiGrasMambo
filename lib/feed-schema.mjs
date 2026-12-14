const ref = (name) => ({ $ref: "#/$defs/" + name });
const array = (items) => ({ type: "array", items });
const record = (properties) => ({ type: "object", required: Object.keys(properties), properties });
const object = (properties) => ({ ...record(properties), additionalProperties: false });
const nullable = (rule) => ({ ...rule, type: [rule.type, "null"] });
const string = { type: "string" };
const text = { type: "string", pattern: "\\S" };
const url = { type: "string", pattern: "^https://[^\\s/]+" };
const number = { type: "number" };
const season = { type: "string", pattern: "^[0-9]{4}$" };
const date = { type: "string", format: "date" };
const review = { enum: ["unreviewed", "developer-reviewed"] };
const sources = array(ref("source"));
const position = array(number);
const line = array(position);
const polygon = array(line);
const geometry = (type, coordinates) => record({ type: { const: type }, coordinates });
const dialect = "https://json-schema.org/draft/2020-12/schema";

export const feedSchema = {
  $schema: dialect,
  ...record({
    feed: { const: "v1" },
    generated: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]+)?Z$" },
    attribution: text, licence: object({ name: text, url }), source: url, docs: url,
  }),
  oneOf: ["regions", "events", "collection", "schema"].map(ref),
  $defs: {
    regions: record({
      regions: array(object({ id: text, slug: text, name: text, timeZone: text, page: url, events: url, routes: url, closures: url, calendar: url })),
    }),
    events: record({ region: object({ id: text, name: text }), seasons: array(season), events: array(ref("event")) }),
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
    collection: record({
      type: { const: "FeatureCollection" },
      features: array(record({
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
        geometry("Point", position), geometry("MultiPoint", line),
        geometry("LineString", line), geometry("MultiLineString", polygon),
        geometry("Polygon", polygon), geometry("MultiPolygon", array(polygon)),
        record({ type: { const: "GeometryCollection" }, geometries: array(ref("geometry")) }),
      ],
    },
    schema: record({ $schema: { const: dialect }, $defs: { type: "object" }, oneOf: array({ type: "object" }) }),
  },
};
