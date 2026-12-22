// Light or dark, before the page is drawn: a choice made with the header switch and kept on this
// phone wins; without one the page follows the phone's own setting (the stylesheet does that).
(function () {
  try {
    var size = Number(localStorage.getItem("mambo-size"));
    if ([100,125,150,200].includes(size)) document.documentElement.dataset.size = size;
    var t = JSON.parse(localStorage.getItem("mambo-theme") || "null");
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
  } catch (e) { /* nothing kept, or storage is off: follow the phone */ }
})();
