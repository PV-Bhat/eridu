/**
 * The one entry script. The script in the head of `index.html` has already chosen the page.
 * The light pages and the 3D viewer are separate bundles, so a light page never downloads Three.js.
 */
const { boot } = document.documentElement.dataset;

/** A chunk request can fail for a moment. Try it twice before the visitor sees an error. */
function load<T>(chunk: () => Promise<T>): Promise<T> {
  return chunk().catch(() => new Promise((resolve) => setTimeout(resolve, 400)).then(chunk));
}

if (boot === "site") {
  load(() => import("./site"))
    .then((site) => site.startSite())
    .catch((error) => {
      console.error("Could not start Open ERiDU", error);
      const page = document.getElementById("page")!;
      const retry = Object.assign(document.createElement("button"), { className: "btn", textContent: "Reload the page" });
      retry.onclick = () => location.reload();
      page.append(Object.assign(document.createElement("p"), { textContent: "This page did not load." }), retry);
    });
} else if (boot !== "moved") {
  document.getElementById("site")?.remove();
  load(() => import("./viewer-boot")).catch((error) => {
    console.error("Could not start ERiDU", error);
    const status = document.querySelector(".arrival-status");
    if (status) status.textContent = "The viewer did not load. Reload the page.";
  });
}
