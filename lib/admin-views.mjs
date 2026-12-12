// The admin screen's HTML, as plain functions of what to show. Browser-safe; site/admin.mjs is the glue.
// Sections appear by capability (lib/admin.mjs), so a new admin job is a new section here.
import { EXPIRES_MAX_DAYS, LABELS, PRESETS, can, validExpires } from "./admin.mjs";
import { KINDS, kindOf, noteSummary, PHOTO_TYPES } from "./admin-notes.mjs";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const DAY_MS = 86_400_000;
const when = (ms, timeZone) => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(ms));
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const holds = (me, capability) => Array.isArray(me?.capabilities) && me.capabilities.includes(capability);
const labelWords = (label) => (Object.hasOwn(LABELS, label) ? LABELS[label] : null);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The page's skeleton. `me`: what the backend said about this key, or null when not checked yet.
// A key that holds a capability sees its section; the backend still decides which parades it reaches.
// Capabilities with no parade to point at (reports, keys) open only for a key with no scope, as can() says.
export function adminView({ hasKey, me, live, region, now = Date.now() }) {
  const out = ['<section class="admin">', "<h1>Admin</h1>"];
  if (!live) out.push('<p class="note">The backend has no address yet. Notes are kept on this phone and sent once it has one.</p>');
  if (!hasKey) {
    out.push(`<form data-adm-form="key" class="stack">
<p>Paste this device's key. It stays on this phone; anyone holding it can act as you, so keep it to yourself.</p>
<label for="adm-key">Device key</label>
<input id="adm-key" name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required>
<button type="submit">Save the key</button>
</form>`);
    out.push("</section>");
    return out.join("\n");
  }
  const words = me && labelWords(me.label);
  const who = me ? `${esc(me.name)}${words ? ` (${esc(words)})` : ""}` : "a key not checked yet";
  const through = me && Number.isFinite(me.expires) ? ` This key works through ${dayOf(me.expires - 1)}.` : "";
  out.push(`<p>Signed in on this device as ${who}.${through} Working in ${esc(region?.name ?? "no region")} (<a href="#/regions">change</a>). <button type="button" data-adm="forget">Forget the key</button></p>`);
  const left = me && Number.isFinite(me.expires) ? Math.ceil((me.expires - now) / DAY_MS) : null;
  if (left !== null && left >= 1 && left <= 14) out.push(`<p class="warn">This key expires in ${plural(left, "day")}. Ask for a new one before then.</p>`);
  out.push('<div id="adm-status" role="status" aria-live="polite"></div>');
  // Like can() in lib/admin.mjs, a key past its expiry holds nothing; scope is the backend's to judge.
  const held = (capability) => holds(me, capability) && Number.isFinite(me.expires) && now < me.expires;
  const may = (capability) => !me || held(capability);
  if (may("notes:write")) out.push('<h2>New note</h2><div id="adm-form"></div><h2>Waiting to send</h2><div id="adm-out"></div>');
  if (!me || held("notes:read") || held("notes:write")) out.push(`<h2>${held("notes:read") ? "Notes" : "Sent from this key"}</h2><div id="adm-notes"><button type="button" data-adm="load-notes">Show the latest notes</button></div>`);
  if (held("live:status") || held("live:hide")) out.push('<h2>Live</h2><div id="adm-live"></div>');
  if (me && can(me, "reports:read", null, now)) out.push('<h2>Reports</h2><div id="adm-reports"><button type="button" data-adm="load-reports">Show the reports</button></div>');
  if (me && can(me, "keys:manage", null, now)) out.push('<h2>Device keys</h2><div id="adm-keys"><button type="button" data-adm="load-keys">Show the keys</button></div>');
  if (held("flags:device")) out.push('<h2>This device</h2><div id="adm-device"></div>');
  out.push('<h2>Today\'s counts</h2><div id="adm-counts"><button type="button" data-adm="load-counts">Show today\'s counts</button></div>');
  out.push("</section>");
  return out.join("\n");
}

// This phone's own switches for unfinished features: one checkbox per flag the build knows (`flags`,
// name -> boolean; `words`, name -> sentence), ticked when the device copy (`device`) has it on.
export function deviceHtml({ flags, words, device }) {
  const names = Object.keys(flags ?? {});
  const note = '<p class="note">These switches change this phone only. They turn on features that are not finished.</p>';
  if (names.length === 0) return `${note}<p>No unfinished features in this build.</p>`;
  const rows = names.map((n) => `<li><label class="check"><input type="checkbox" name="flag" value="${esc(n)}"${device?.[n] === true ? " checked" : ""}> ${esc(n)}: ${esc(words?.[n] ?? "")}</label></li>`).join("");
  return `${note}<ul>${rows}</ul><p><button type="button" data-adm="device-save">Save</button> <button type="button" data-adm="device-off">Turn all off</button></p>`;
}

// Today's parades first, then the rest by date.
export function paradeOptions(rows, today, chosen = null) {
  const sorted = [...rows].sort((a, b) => Number(b.date === today) - Number(a.date === today) || String(a.date).localeCompare(String(b.date)) || a.name.localeCompare(b.name));
  return sorted.map((r) => `<option value="${esc(r.id)}"${r.id === chosen ? " selected" : ""}>${r.date === today ? "Today: " : ""}${esc(r.name)}, ${esc(r.city)}</option>`).join("");
}

export function fieldsHtml(kind, values = {}) {
  return kind.fields.map((f) => {
    const id = `adm-f-${f.id}`;
    const req = f.required ? " required" : "";
    if (f.type === "choice") {
      const opts = f.options.map((o) => `<option${values[f.id] === o ? " selected" : ""}>${esc(o)}</option>`).join("");
      return `<label for="${id}">${esc(f.label)}</label><select id="${id}" name="f.${esc(f.id)}"${req}><option value="">Pick one</option>${opts}</select>`;
    }
    return `<label for="${id}">${esc(f.label)}</label><input id="${id}" name="f.${esc(f.id)}" maxlength="${f.max}" value="${esc(values[f.id] ?? "")}"${req}>`;
  }).join("\n");
}

export function noteFormHtml({ kindId = KINDS[0].id, rows, today, parade = null }) {
  const kind = kindOf(kindId) ?? KINDS[0];
  const groups = [...new Set(KINDS.map((k) => k.group))];
  const kinds = groups.map((g) => `<optgroup label="${esc(g)}">${KINDS.filter((k) => k.group === g).map((k) => `<option value="${k.id}"${k.id === kind.id ? " selected" : ""}>${esc(k.label)}</option>`).join("")}</optgroup>`).join("");
  const none = kind.parade ? "" : '<option value="">No parade</option>';
  return `<form data-adm-form="note" class="stack">
<label for="adm-kind">What</label><select id="adm-kind" name="kind" data-adm="kind">${kinds}</select>
<label for="adm-parade">Parade</label><select id="adm-parade" name="parade"${kind.parade ? " required" : ""}>${none}${paradeOptions(rows, today, parade)}</select>
${fieldsHtml(kind)}
<label for="adm-text">Notes${kind.words ? "" : " (optional)"}</label><textarea id="adm-text" name="text" rows="3" maxlength="2000"${kind.words ? " required" : ""}></textarea>
<label for="adm-photo">Photo (optional)</label><input id="adm-photo" name="photo" type="file" accept="${PHOTO_TYPES.join(",")},image/*" capture="environment">
${kind.spot ? '<label class="check"><input type="checkbox" name="spot" checked> Save where I am now</label>' : ""}
<button type="submit">Save the note</button>
</form>`;
}

// `items`: what waits on the phone, [{ note, photo }].
export function outboxHtml(items, { live, timeZone }) {
  if (items.length === 0) return "<p>Nothing waiting.</p>";
  const list = items.map(({ note, photo }) => `<li>${esc(noteSummary(note))}${note.parade ? ` (${esc(note.parade)})` : ""}, ${esc(when(note.at, timeZone))}${photo ? ", with a photo" : ""}${note.lat === null ? ", no position" : ""}</li>`).join("");
  return `<ul>${list}</ul>${live ? '<button type="button" data-adm="send">Send now</button>' : ""}`;
}

export function notesListHtml(notes, { me, timeZone, names = {} }) {
  if (notes.length === 0) return "<p>No notes yet.</p>";
  const update = holds(me, "notes:write");
  const rows = [...notes].reverse().map((n) => {
    const where = n.lat !== null ? ` <a href="https://www.openstreetmap.org/?mlat=${n.lat}&amp;mlon=${n.lon}#map=19/${n.lat}/${n.lon}" rel="noopener noreferrer" target="_blank">map</a>` : "";
    const photo = n.photo ? ` <button type="button" data-adm="photo" data-id="${esc(n.id)}">Photo</button>` : "";
    const acts = update && n.status === "open" ? ` <button type="button" data-adm="status" data-id="${esc(n.id)}" data-status="used">Used</button> <button type="button" data-adm="status" data-id="${esc(n.id)}" data-status="set-aside">Set aside</button>` : "";
    const by = n.by ? `, ${esc(n.by)}` : "";
    return `<li data-note="${esc(n.id)}"><p>${esc(noteSummary(n))}</p><p class="note">${esc(names[n.parade] ?? n.parade ?? "No parade")}, ${esc(when(n.at, timeZone))}${by}, ${esc(n.status)}.${where}${photo}${acts}</p></li>`;
  }).join("");
  return `<ul class="adm-notes">${rows}</ul>`;
}


const SCOPE_LISTS = ["regions", "events", "organisers"];

// A key's reach in words; no list at all is every parade.
export function scopeWords(scope) {
  const parts = SCOPE_LISTS.filter((l) => Array.isArray(scope?.[l]) && scope[l].length > 0).map((l) => `${l} ${scope[l].join(", ")}`);
  return parts.length ? parts.join("; ") : "every parade";
}

const STATUS_STATES = [
  ["rolled", "Rolled"], ["delayed", "Delayed"], ["cancelled", "Cancelled"], ["moved", "Moved to a new date"], ["postponed", "Postponed"], ["ended", "Ended"],
];
const HOLD_KINDS = [["sighting", "Parade position reports"], ["parking", "Parking reports"], ["all", "All live reports"]];

// The parades rolling today in the working region, each under its occurrence key.
export const todaysRows = (rows, today, region) => rows
  .filter((r) => r.date === today && (!region?.id || !r.region || r.region === region.id))
  .map((r) => ({ ...r, key: r.key ?? `${r.id}@${r.date}` }));

// The Live section: pick a parade, then post or clear its status, pause or resume its live reports,
// or clear its readings. What is offered follows the key's capabilities.
export function liveHtml({ rows, today, region, me, state = "rolled" }) {
  const list = todaysRows(rows, today, region);
  if (list.length === 0) return `<p>No parades today in ${esc(region?.name ?? "this region")}.</p>`;
  const picker = `<label for="adm-lo">Parade</label><select id="adm-lo" name="o">${list.map((r) => `<option value="${esc(r.key)}">${esc(r.name)}, ${esc(r.city)}</option>`).join("")}</select>`;
  const out = [picker];
  if (holds(me, "live:status")) {
    const states = STATUS_STATES.map(([v, label]) => `<option value="${v}"${v === state ? " selected" : ""}>${esc(label)}</option>`).join("");
    out.push(`<form data-adm-form="live-status" class="stack">
<label for="adm-lstate">What happened</label><select id="adm-lstate" name="state" data-adm="live-state">${states}</select>
<label for="adm-lnote">The source's words (optional)</label><input id="adm-lnote" name="note" maxlength="200">
<div id="adm-lnew"${state === "moved" ? "" : " hidden"}><label for="adm-lnewdate">New date</label><input id="adm-lnewdate" name="newDate" type="date"></div>
<label for="adm-lsrc">Source name</label><input id="adm-lsrc" name="sourceName" maxlength="80" required>
<label for="adm-lurl">Source link (optional)</label><input id="adm-lurl" name="sourceUrl" type="url" maxlength="300" placeholder="https://">
<button type="submit">Post status</button> <button type="button" data-adm="status-clear">Clear status</button>
</form>`);
  }
  if (holds(me, "live:hide")) {
    const kinds = HOLD_KINDS.map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join("");
    const everything = Object.keys(me.scope ?? {}).length === 0 ? '<label class="check"><input type="checkbox" name="everything"> Every parade, not just the one picked</label>' : "";
    out.push(`<form data-adm-form="live-hold" class="stack">
<label for="adm-lhours">Hours</label><input id="adm-lhours" name="hours" type="number" min="1" max="48" value="4" required>
<label for="adm-lkind">Pause</label><select id="adm-lkind" name="kinds">${kinds}</select>
${everything}
<button type="submit">Pause live reports</button> <button type="button" data-adm="hold-clear">Resume</button>
</form>
<p><button type="button" data-adm="live-wipe">Clear this parade's readings</button></p>`);
  }
  return out.join("\n");
}

// Visitors' corrections, newest first. A report is deleted when it is done.
// `capped`: the backend sent a full page, so older ones may be waiting behind them.
export function reportsHtml(reports, { timeZone, names = {}, kinds = {}, capped = false }) {
  const note = `<p class="note">Reports are deleted when you press Done.${capped ? " This is the newest 200 waiting; press Done on some to see older ones." : ""}</p>`;
  if (reports.length === 0) return `${note}<p>No reports.</p>`;
  const items = [...reports].sort((a, b) => b.received - a.received).map((r) => {
    const link = typeof r.source === "string" && r.source.startsWith("https://") ? ` <a href="${esc(r.source)}" rel="noopener noreferrer" target="_blank">link</a>` : "";
    return `<li data-report="${esc(r.id)}"><p>${esc(names[r.event] ?? r.event)}, ${esc(kinds[r.kind] ?? r.kind)}</p><p>${esc(r.text)}${link}</p><p class="note">${esc(when(r.received, timeZone))} <button type="button" data-adm="report-done" data-id="${esc(r.id)}">Done</button></p></li>`;
  }).join("");
  return `${note}<ul>${items}</ul>`;
}

// Readings accepted on a day: the whole day, then each parade (reports count for the day only).
export function countsHtml({ day, counts }, { names = {} }) {
  const n = (scope, kind) => counts.find((c) => c.scope === scope && c.kind === kind)?.n ?? 0;
  const words = (scope) => `${plural(n(scope, "sighting"), "sighting")}, ${n(scope, "parking")} parking`;
  const scopes = [...new Set(counts.map((c) => c.scope).filter((s) => s !== ""))].sort();
  const each = scopes.map((s) => {
    const id = s.slice(0, s.lastIndexOf("@"));
    return `<li>${esc(names[id] ?? id)}: ${words(s)}</li>`;
  }).join("");
  return `<p>${esc(day)}: ${words("")}, ${plural(n("", "report"), "report")} accepted.</p>${each ? `<ul>${each}</ul>` : ""}`;
}

// A date for a date field: the last day a key may run, as the key rules count it.
const lastDay = (ms) => dayOf(ms - 1);

export function keysHtml(keys, { self, made = null, timeZone, me = null, rows = [], now = Date.now() }) {
  const list = keys.map((k) => {
    const words = labelWords(k.label);
    const state = k.revoked ? ", revoked" : k.id === self ? ", this device" : Number.isFinite(k.expires) && k.expires <= now ? ", expired" : "";
    const revoke = !k.revoked && k.id !== self ? ` <button type="button" data-adm="revoke" data-id="${esc(k.id)}">Revoke</button>` : "";
    const until = Number.isFinite(k.expires) ? `, through ${lastDay(k.expires)}` : "";
    return `<li>${esc(k.name)}${words ? ` (${esc(words)})` : ""}: ${esc((k.capabilities ?? []).join(", "))}; ${esc(scopeWords(k.scope))}${until}, made ${esc(when(k.made, timeZone))}${state}${revoke}</li>`;
  }).join("");
  const shown = made ? `<div class="notice" role="note"><p>The new key for ${esc(made.name)}, shown this once. Paste it on that device at #/admin:</p><p><code>${esc(made.key)}</code></p></div>` : "";

  const held = Array.isArray(me?.capabilities) ? me.capabilities : [];
  const presets = Object.entries(PRESETS).filter(([, caps]) => caps.every((c) => held.includes(c)))
    .map(([name, caps]) => `<option value="${esc(name)}">${esc(name)}: ${esc(caps.join(", "))}</option>`).join("");
  const labels = Object.entries(LABELS).map(([id, words]) => `<option value="${esc(id)}">${esc(words)}</option>`).join("");
  const unscoped = Object.keys(me?.scope ?? {}).length === 0;
  const first = (list) => [...new Set(list)];
  const regionIds = unscoped ? first(rows.map((r) => r.region).filter(Boolean)) : me.scope.regions ?? [];
  const named = new Map(rows.map((r) => [r.id, r.name]));
  const eventIds = unscoped ? first(rows.map((r) => r.id)) : me.scope.events ?? [];
  const pick = (name, label, ids, words = (id) => id) => (ids.length === 0 ? "" : `<label for="adm-k${name}">${label}</label><select id="adm-k${name}" name="${name}" multiple size="4">${ids.map((id) => `<option value="${esc(id)}">${esc(words(id))}</option>`).join("")}</select>`);
  const cap = Number.isFinite(me?.expires) ? me.expires : Infinity;
  const fallback = validExpires(null, now, cap) ?? now + 1;
  const max = Math.min(cap - 1, now + EXPIRES_MAX_DAYS * DAY_MS);
  const reach = unscoped ? '<p class="note">Pick nothing and the key reaches every parade.</p>' : '<p class="note">This key can only give out what it reaches itself.</p>';
  const form = presets === "" ? "" : `<form data-adm-form="new-key" class="stack">
<label for="adm-kname">New device's name</label><input id="adm-kname" name="name" maxlength="40" required>
<label for="adm-kpreset">What it may do</label><select id="adm-kpreset" name="preset">${presets}</select>
<label for="adm-klabel">Words shown with its readings</label><select id="adm-klabel" name="label">${labels}</select>
${pick("regions", "Regions", regionIds)}
${pick("events", "Parades", eventIds, (id) => named.get(id) ?? id)}
${reach}
<label for="adm-kexp">Works through</label><input id="adm-kexp" name="expires" type="date" value="${lastDay(fallback)}" min="${dayOf(now)}" max="${dayOf(max)}" required>
<button type="submit">Make a key</button>
</form>`;
  return `<ul>${list}</ul>${shown}${form}`;
}
