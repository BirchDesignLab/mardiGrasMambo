// The ready check, what this phone has saved, and the install invite, as HTML text (flag "offline-ui"). The page
// loads it only with the flag on, so with it off it is no part of the offline core. Pure: data in, a fragment out.
import { BACK, band, esc, link } from "./views.mjs";
import { listDate, sizeText } from "./offline.mjs";
import { PARADE_DAY_NOTE, STORAGE_KEPT, STORAGE_NOT_KEPT } from "./ready.mjs";

// The install invite (behind offline-ui), for `kind` from inviteFor: iPhone steps (Apple's), the
// Android install button when the browser gave one, else the menu words (not checked on Samsung
// Internet or Firefox). Each can be dismissed. `name` is the app's short name.
export function inviteView(kind, { name = "Mambo" } = {}) {
  const say = (text, button = "") => `<div class="note" data-invite="${kind}">
<p>${esc(text)}</p>
<div class="actions">${button}<button type="button" data-action="dismiss-invite">Dismiss</button></div>
</div>`;
  if (kind === "ios") return say("Keep it for parade day: tap Share, then Add to Home Screen. If you do not see it, tap Edit Actions.");
  if (kind === "android-prompt") return say("Keep it for parade day.", `<button type="button" data-action="install-app">Install ${esc(name)}</button>`);
  if (kind === "android-menu") return say("Keep it for parade day: open the browser menu, then Install app or Add to Home screen.");
  return "";
}

// The ready check (lib/offline.mjs readiness or dayReadiness): one line, its one action, and a
// detail that opens under it. `open` keeps the detail open across a redraw; `sources` are the
// parade's own sources, named in the reminder on a parade day. The page finds the pieces by their
// data attributes: [data-ready-line] is rewritten in place while a save runs.
export function readyStripView(r, { open = false, sources = [], invite = null } = {}) {
  const a = r.action;
  // The at-risk strip already gives the iPhone steps; they are not said twice. The invite is one
  // block: a second line under the strip right after a save, else a line of the detail.
  const said = a?.kind === "steps";
  const inviteLine = invite?.line && !(said && invite.line === "ios") ? inviteView(invite.line, invite) : "";
  const inviteDetail = !inviteLine && invite?.detail && !(said && invite.detail === "ios") ? inviteView(invite.detail, invite) : "";
  const button = !a || a.kind === "steps" ? ""
    : a.kind === "copy-link" ? `<button type="button" data-action="copy-link">${esc(a.label)}</button>`
      : `<button type="button" data-action="save-packs" data-packs="${esc(a.packs.join(" "))}">${esc(a.label)}</button>`;
  const toggle = `<button type="button" data-action="toggle-ready" aria-expanded="${open ? "true" : "false"}" aria-controls="ready-detail">Details</button>`;
  const parts = r.parts.map((p) => `<li><span aria-hidden="true">${p.ok ? "&#10003;" : "&#10007;"}</span> ${esc(p.label)}<span class="sr">${p.ok ? ", saved" : ", not saved"}</span></li>`);
  const notes = r.notes.map((n) => `<li>${esc(n)}${n === PARADE_DAY_NOTE && sources.length > 0 ? ` ${sources.map(link).join(", ")}` : ""}</li>`);
  return `<div class="notice ready-strip" data-ready data-state="${esc(r.state)}">
<p data-ready-line>${esc(r.line)}</p>
<div class="actions">${button}${toggle}</div>
${a?.kind === "steps" ? `<p class="note" data-ready-steps>${esc(a.text)}</p>\n` : ""}${inviteLine ? `${inviteLine}\n` : ""}<ul id="ready-detail"${open ? "" : " hidden"}>
${[...parts, ...notes, ...(inviteDetail ? [`<li>${inviteDetail}</li>`] : [])].join("\n")}
</ul>
</div>`;
}

// What this phone has saved (savedList), each with Remove. The drawing code has no button: it goes
// with the last map. `estimate` is the browser's storage figure, `persisted` whether the phone
// promised to keep it.
export function savedView(list, { persisted = null, estimate = null, built, timeZone = "UTC" } = {}) {
  const items = list.filter((i) => i.packs.length > 0);
  const code = list.find((i) => i.kind === "code");
  const day = listDate(built, timeZone);
  const out = [`<section class="saved">`, band("Saved on this phone", { back: BACK })];
  if (items.length > 0) {
    out.push(`<ul class="rows">`, ...items.map((i) => `<li><button type="button" data-action="remove-packs" data-packs="${esc(i.packs.join(" "))}">Remove ${esc(i.title)}<small>${esc(i.detail)}</small></button></li>`), `</ul>`);
  } else {
    out.push(`<p>Nothing is saved on this phone yet.</p>`);
  }
  if (code) out.push(`<p class="note">${esc(`${code.title}: ${code.detail}.`)}</p>`);
  if (typeof estimate?.usage === "number") out.push(`<p>${esc(`About ${sizeText(estimate.usage)} in use on this phone.`)}</p>`);
  if (persisted === true) out.push(`<p class="note">${esc(STORAGE_KEPT)}</p>`);
  else if (persisted === false) out.push(`<p class="note">${esc(STORAGE_NOT_KEPT)}</p>`);
  if (day) out.push(`<p class="note">${esc(`List from ${day}.`)}</p>`);
  out.push(`</section>`);
  return out.join("\n");
}

// Name the reexports so the phone build keeps these helpers.
export { readiness, dayReadiness, savedList, inviteFor, nextInviteStore, persistMoment } from "./ready.mjs";
