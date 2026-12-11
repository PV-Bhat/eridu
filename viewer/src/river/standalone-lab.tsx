import { render } from "preact";
import { Lab } from "./lab";

const archive = document.getElementById("observations")!.textContent!;
render(<Lab archive={archive}/>, document.getElementById("app")!);
