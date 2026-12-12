// The admin screen's HTML, as plain functions of what to show. Browser-safe; site/admin.mjs is the glue.
// Sections appear by capability (lib/admin.mjs), so a new admin job is a new section here.
import { ROLE_LABELS, ROLES, roleCan as can } from "./admin.mjs";
import { KINDS, kindOf, noteSummary, PHOTO_TYPES } from "./admin-notes.mjs";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const when = (ms, timeZone) => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(ms));

// The page's skeleton. `me`: what the backend said about this key, or null when not checked yet.
export function adminView({ hasKey, me, live, region }) {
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
  const who = me ? `${esc(me.name)} (${esc(ROLE_LABELS[me.role] ?? me.role)})` : "a key not checked yet";
  out.push(`<p>Signed in on this device as ${who}. Working in ${esc(region?.name ?? "no region")} (<a href="#/regions">change</a>). <button type="button" data-adm="forget">Forget the key</button></p>`);
  out.push('<div id="adm-status" role="status" aria-live="polite"></div>');
  const may = (cap) => !me || can(me.role, cap);
  if (may("notes:add")) out.push('<h2>New note</h2><div id="adm-form"></div><h2>Waiting to send</h2><div id="adm-out"></div>');
  if (may("notes:read")) out.push(`<h2>${me && can(me.role, "notes:read-all") ? "Notes" : "Sent from this key"}</h2><div id="adm-notes"><button type="button" data-adm="load-notes">Show the latest notes</button></div>`);
  if (me && can(me.role, "keys:manage")) out.push('<h2>Device keys</h2><div id="adm-keys"><button type="button" data-adm="load-keys">Show the keys</button></div>');
  out.push("</section>");
  return out.join("\n");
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
  const update = me && can(me.role, "notes:update");
  const rows = [...notes].reverse().map((n) => {
    const where = n.lat !== null ? ` <a href="https://www.openstreetmap.org/?mlat=${n.lat}&amp;mlon=${n.lon}#map=19/${n.lat}/${n.lon}" rel="noopener noreferrer" target="_blank">map</a>` : "";
    const photo = n.photo ? ` <button type="button" data-adm="photo" data-id="${esc(n.id)}">Photo</button>` : "";
    const acts = update && n.status === "open" ? ` <button type="button" data-adm="status" data-id="${esc(n.id)}" data-status="used">Used</button> <button type="button" data-adm="status" data-id="${esc(n.id)}" data-status="set-aside">Set aside</button>` : "";
    const by = n.by ? `, ${esc(n.by)}` : "";
    return `<li data-note="${esc(n.id)}"><p>${esc(noteSummary(n))}</p><p class="note">${esc(names[n.parade] ?? n.parade ?? "No parade")}, ${esc(when(n.at, timeZone))}${by}, ${esc(n.status)}.${where}${photo}${acts}</p></li>`;
  }).join("");
  return `<ul class="adm-notes">${rows}</ul>`;
}

export function keysHtml(keys, { self, made = null, timeZone }) {
  const list = keys.map((k) => `<li>${esc(k.name)} (${esc(ROLE_LABELS[k.role] ?? k.role)}), made ${esc(when(k.made, timeZone))}${k.revoked ? ", revoked" : k.id === self ? ", this device" : ` <button type="button" data-adm="revoke" data-id="${esc(k.id)}">Revoke</button>`}</li>`).join("");
  const shown = made ? `<div class="notice" role="note"><p>The new key for ${esc(made.name)}, shown this once. Paste it on that device at #/admin:</p><p><code>${esc(made.key)}</code></p></div>` : "";
  const roles = Object.keys(ROLES).reverse().map((r) => `<option value="${r}">${esc(ROLE_LABELS[r] ?? r)}</option>`).join("");
  return `<ul>${list}</ul>${shown}<form data-adm-form="new-key" class="stack">
<label for="adm-kname">New device's name</label><input id="adm-kname" name="name" maxlength="40" required>
<label for="adm-krole">Role</label><select id="adm-krole" name="role">${roles}</select>
<button type="submit">Make a key</button>
</form>`;
}
