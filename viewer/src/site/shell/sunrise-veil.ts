/**
 * The small sunrise veil that covers a 3D city while its first recorded day loads: the authentic pure-white
 * Open ERiDU sun-mark (`public/brand/open-eridu-sun-mark.svg`) rising cleanly above an architectural horizon rule.
 * Plain markup for the light pages (`sunrise-veil.css` draws it). Shows only after 150 ms and fades on first paint.
 */
import "./sunrise-veil.css";

export const SUNRISE_MARK = `<svg class="sv-mark" viewBox="395 112 220 156" width="160" height="114" aria-hidden="true" focusable="false">
<defs>
<radialGradient id="sv-corona-grad" cx="505.14" cy="248" r="108" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#ffd7a1" stop-opacity=".42"/>
<stop offset=".48" stop-color="#f08a45" stop-opacity=".14"/>
<stop offset="1" stop-color="#f08a45" stop-opacity="0"/>
</radialGradient>
<clipPath id="sv-above-horizon"><rect x="395" y="112" width="220" height="151"/></clipPath>
</defs>
<rect class="sv-corona" x="395" y="112" width="220" height="151" fill="url(#sv-corona-grad)"/>
<g class="sv-sun-group" clip-path="url(#sv-above-horizon)" fill="#fff">
<g class="sv-rays">
<path fill-rule="evenodd" d="M480.5 194L477.5 199V202L476.5 203V207L476 207.5H466L465.1 207V206L463.5 204L461 201.6L456 198.8L428.9 188L432 187.3L456 191H465L469 189.6L472 186.6L474 188.5H475L476 189.5H477L479 191.5H480L480.5 192Z"/>
<path fill-rule="evenodd" d="M460 156.1L472 166.3L479 171.2L483 172.8L485 173L491 170.7L492.5 173V175L493.5 176V178L495.5 181L495 181.5H493L492 182.5H491L489 184.5H488L481.5 191L481 192.5L480 191.5H479L477 189.5L474 188.5L471.7 186L472.5 185L472.8 182L472.5 179L471.2 176L459.6 157Z"/>
<path fill-rule="evenodd" d="M505 126.4L506.6 135L506.7 140L507.5 143L508.6 155L510.7 164L511.6 166L514.5 169L519 170.5L519.4 171L519.5 172L518.5 173V175L516.5 178V180L516 180.5H512L511 179.5H499L498 180.5H495L493.5 178V176L492.5 175V173L491.5 172L492 170.3L496 169.1L498.2 167L500 162.7L502 153L504 132Z"/>
<path fill-rule="evenodd" d="M550.6 157L541.8 171L538.2 178L537.2 183L539.1 187L538 188.5H537L536 189.5H535L533 191.5L530 192.5L521 183.5H520L519 182.5H518L515.5 181L516.5 180V178L518.5 175V173L520 171L525 173H527L530 172L536 168L548 157.8L550 156.6Z"/>
<path fill-rule="evenodd" d="M581.5 188L561 195.8L553 199.5L548 202.6L545.8 205L545 207L544.6 214L544 214.5H540L539 213.5H535L533.5 212V202L532.5 201V198L529.5 193L532 191.5H533L535 189.5H536L539 187.6L541 189.5L544 190.8L553 191L568 189.2L578 187.4Z"/>
</g>
<circle class="sv-sun" cx="505.14" cy="207.86" r="39.82"/>
</g>
<path stroke="rgb(255 244 228 / .34)" stroke-width="1" d="M395 263.5H615"/>
<rect x="476" y="261.5" width="59" height="4" rx="1" fill="#fff"/>
</svg>`;

/** The veil itself, as markup. `status` says what is coming, in plain words. */
export function sunriseVeil(status: string, className: string): string {
  return `<div class="sunrise-veil ${className}" data-on="false" aria-hidden="true">${SUNRISE_MARK}<span class="sv-status">${status}</span></div>`;
}
