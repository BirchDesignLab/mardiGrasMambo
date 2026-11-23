// The tile reader imports this name for browsers with no built-in way to unpack gzip.
// Every browser this page supports has one, so the fallback is not shipped. If it is ever
// reached, the map fails and the page shows the route in words instead.
export function decompressSync() {
  throw new Error("this browser cannot unpack the map file");
}
