// The rules for a "something wrong" report. Pure and browser-safe: the page and the worker both
// import this file, so what the form accepts and what the worker accepts cannot drift apart.
export const REPORT_KINDS = [
  { id: "date-time", label: "The date or time" },
  { id: "route", label: "The route" },
  { id: "parking", label: "Closures, bus or parking" },
  { id: "cancelled", label: "It is canceled or moved" },
  { id: "other", label: "Something else" },
];

// Things people send to be added, read and approved by hand before anything shows: a krewe's own
// card, and a business on the route that is open during the parade. They travel the same way as a
// report; the page composes the fields into the text.
export const SUBMIT_KINDS = [
  { id: "krewe-card", label: "A card from the krewe" },
  { id: "open-place", label: "Open during the parade" },
];
export const PLACE_OFFERS = [
  { id: "open", label: "Open during the parade" },
  { id: "restroom", label: "Restroom for customers" },
  { id: "food", label: "Food" },
  { id: "drinks", label: "Drinks" },
  { id: "king-cake", label: "Sells king cake" },
];
export const kindLabel = (id) => [...REPORT_KINDS, ...SUBMIT_KINDS].find((k) => k.id === id)?.label ?? null;
export const isSubmitKind = (id) => SUBMIT_KINDS.some((k) => k.id === id);

export const LIMITS = { text: 600, source: 300, queue: 5, body: 8192 };
