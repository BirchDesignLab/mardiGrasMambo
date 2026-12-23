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
    const preview = line.parentNode.nextElementSibling;
    line.parentNode.hidden = false;
    const problem = preview ? "Only part of the guide loaded." : "Could not load the guide. Check your connection.";
    line.innerHTML = (failed ? problem : "Still loading the guide...") + "<button>Try again</button>";
    const retry = line.lastChild;
    let checking;
    retry.onclick = async () => {
      if (!preview) return location.reload();
      if (checking) return;
      checking = true;
      line.firstChild.data = "Checking the connection...";
      try {
        const res = await fetch("app.mjs", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout?.(10000) });
        if (res.ok && retry.isConnected) return location.reload();
      } catch {}
      checking = false;
      line.firstChild.data = "Still no connection. Try again later.";
    };
    // Leave ordinary links and folded details usable while the guide is unavailable.
    if (preview) preview.onclick = e => {
      if (!e.target.closest('button,a[href^="#/"]')) return;
      e.preventDefault();
      retry.focus();
      line.scrollIntoView({ block: "center" });
    };
  }
  const wait = setTimeout(loading, 12000);
  addEventListener("error", e => {
    if (e.target.type === "module") {
      clearTimeout(wait);
      loading(true);
    }
  }, true);
})();
