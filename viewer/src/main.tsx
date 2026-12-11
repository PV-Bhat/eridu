import { render } from "preact";

// Keep the WebGL renderer and its materials out of the first map paint.
// Existing deep links (including ?city, ?run, /prototype and ?classic) retain their meaning.
const params = new URLSearchParams(location.search);
if (!location.pathname.endsWith("/prototype") && (!location.search || params.has("atlas"))) {
  void import("./river").then(({ Atlas }) => render(<Atlas/>, document.getElementById("app")!));
} else {
  void import("./observatory");
}
