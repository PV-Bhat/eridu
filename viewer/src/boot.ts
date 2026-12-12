import { beginArrival } from "./arrival";

const params = new URLSearchParams(location.search);
const classic = params.has("classic") && !params.has("prototype") && !location.pathname.startsWith("/prototype");
const panel = document.getElementById("arrival")!;
if (classic || params.has("gallery")) panel.hidden = true;
else beginArrival();

void import("./main").catch(error => {
  console.error("Could not start ERiDU", error);
  panel.hidden = false;
  panel.querySelector("strong")!.textContent = "Couldn’t open the viewer";
  const retry = document.createElement("button");
  retry.textContent = "Try again";
  retry.onclick = () => location.reload();
  panel.querySelector(".reading span")!.replaceChildren(retry);
});
