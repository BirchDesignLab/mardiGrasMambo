// Light or dark, before the page is drawn: a choice made with the header switch and kept on this
// phone wins; without one the page follows the phone's own setting (the stylesheet does that).
(function () {
  try {
    var size = Number(localStorage.getItem("mambo-size"));
    if ([100,125,150,200].includes(size)) document.documentElement.dataset.size = size;
    var t = JSON.parse(localStorage.getItem("mambo-theme") || "null");
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
  } catch (e) { /* nothing kept, or storage is off: follow the phone */ }
  // A missing import stops the guide before it can draw its own error.
  function loading(failed) {
    const line = document.querySelector("#boot p");
    if (!line) return;
    line.innerHTML = (failed ? "Could not load the guide. Check your connection." : "Still loading the guide...") + "<button>Try again</button>";
    line.lastChild.onclick = () => location.reload();
  }
  const wait = setTimeout(loading, 12000);
  addEventListener("error", e => {
    if (e.target.type === "module") {
      clearTimeout(wait);
      loading(true);
    }
  }, true);
})();
