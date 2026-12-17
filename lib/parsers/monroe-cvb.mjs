// Monroe-West Monroe CVB lists every event in a card with a calendar date, a linked name and
// an optional town. Keep dated cards whose names pair "Parade" with Mardi Gras, Krewe or Carnival.
import { candidate, makeDate, monthNumber, htmlText, parseTime, dedupe } from "./common.mjs";

const SOURCE = "monroe-cvb";
const REGION = "la-north";
const CARD = /<article\b[^>]*\sclass=["'][^"']*\bcard--listing\b[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;

function span(card, field) {
  const match = new RegExp(`<span\\b[^>]*\\sclass=["']${field}["'][^>]*>([\\s\\S]*?)</span>`, "i").exec(card);
  return match?.[1] ?? "";
}

export function parseMonroeCvb(html, { read = null } = {}) {
  const out = [];
  for (const [, card] of String(html).matchAll(CARD)) {
    const link = /<a\b[^>]*\sdata-dms-partner-name=(["'])(.*?)\1/i.exec(card);
    const name = htmlText(link?.[2] ?? "");
    if (!/\bparade\b/i.test(name) || !/\b(mardi gras|krewe|carnival)\b/i.test(name)) continue;

    const month = htmlText(span(card, "cal-date__month"));
    const day = htmlText(span(card, "cal-date__day"));
    const year = htmlText(span(card, "cal-date__year"));
    if (!/^[a-z]{3}$/i.test(month) || !/^\d{1,2}$/.test(day) || !/^\d{4}$/.test(year)) continue;
    const { date } = makeDate({ year: Number(year), month: monthNumber(month), day: Number(day) });
    if (!date) continue;

    const lastLine = span(card, "card__address").split(/<br\s*\/?>/i).pop();
    const place = htmlText(span(card, "card__region")) || /^([^,]+),\s*LA\b/i.exec(htmlText(lastLine))?.[1];
    const time = parseTime(htmlText(span(card, "card__time")));
    out.push(candidate({ source: SOURCE, region: REGION, name, date, time, place, asWritten: `${month} ${day} ${year}`, read }));
  }
  return dedupe(out);
}
