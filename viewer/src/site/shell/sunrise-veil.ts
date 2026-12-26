/**
 * The small sunrise that covers a 3D city while its first recorded day loads: the white sun of the arrival screen rising
 * behind a Roman skyline, with its warm corona. It is plain markup for the light pages, and `sunrise-veil.css` draws it.
 * A veil shows only when the city takes longer than 150 ms, and cross-fades out as the first frame paints.
 */
import "./sunrise-veil.css";

export const SUNRISE_MARK = `<svg class="sv-mark" viewBox="0 0 160 72" width="160" height="72" aria-hidden="true" focusable="false">
<defs><radialGradient id="sv-corona" cx="80" cy="54" r="58" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffd7a1" stop-opacity=".55"/><stop offset=".45" stop-color="#ff9e5a" stop-opacity=".18"/><stop offset="1" stop-color="#ff9e5a" stop-opacity="0"/></radialGradient></defs>
<circle class="sv-corona" cx="80" cy="54" r="58" fill="url(#sv-corona)"/>
<g class="sv-rays" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".7"><path d="M80 18v-9M58 25l-5-7M102 25l5-7M43 38l-8-4M117 38l8-4"/></g>
<circle class="sv-sun" cx="80" cy="54" r="22" fill="#fff"/>
<path class="sv-skyline" fill="#0b1024" d="M0 72V60h14v-6h3v6h6v-9l4-3 4 3v9h6V50h2v-3h6v3h2v10h5v-5h18v-4c0-6 4-10 10-10s10 4 10 10v4h18v5h5V50h2v-3h6v3h2v10h6v-9l4-3 4 3v9h6v-6h3v6h14v12z"/>
<path stroke="#ffd7a1" stroke-opacity=".55" stroke-width="1" d="M0 60.500h160"/>
</svg>`;

/** The veil itself, as markup. `status` says what is coming, in plain words. */
export function sunriseVeil(status: string, className: string): string {
  return `<div class="sunrise-veil ${className}" aria-hidden="true">${SUNRISE_MARK}<span class="sv-status">${status}</span></div>`;
}
