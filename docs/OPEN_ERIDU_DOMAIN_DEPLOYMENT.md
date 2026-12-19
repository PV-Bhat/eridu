# Open Eridu Standalone Domain Deployment Guide (Project ERiDU v12.3.4)

This engineering runbook covers every step required to launch **Open Eridu** (hosting **Project ERiDU** `v12.3.4`) on a standalone custom domain using **Netlify** or **Cloudflare Pages**, with zero third-party runtime requests, absolute Open Graph social previews across every route, fast `.epack` binary delivery, and strict security headers.

All asset paths, byte sizes, corpus totals (`199` complete worlds, `149` standard, `50` cooperative, `179` Act II continuations, `4` labs, `9` models, `7` figures, `189.33x` peak), and Episode 1 metrics (`astra-castle-n20-02`, `77x` Act II growth from `11,050,909` to `851,682,811`) come directly from the shipped repository artifacts (`viewer/src/prototype/corpus-facts.ts`, `viewer/public/episodes/ep1.json`, and `viewer/public/episodes/ep1-chapters-index.json`).

---

## 1. Domain Architecture and Canonical Origin Posture

### 1.1 Recommended Canonical Host

Pick **one** primary apex domain (for example `https://openeridu.org`, or your purchased domain such as `https://openeridu.com`) and enforce it as the single canonical origin:

- **Primary canonical origin (`VITE_SITE_URL`):** `https://openeridu.org` (no trailing slash).
- **Permanent `301` redirect aliases:** Forward `https://www.openeridu.org/*`, `http://openeridu.org/*`, and any secondary domains (e.g. `https://openeridu.com/*`, `https://projecteridu.com/*`) to `https://openeridu.org/$1` preserving query strings (`?screen=watch&ep=1&ch=3&t=41`, `?run=astra-castle-n20-02&day=45&lens=trade`).
- **Why single canonical origin matters:**
  - Social crawlers (X/Twitterbot, Discord, Slack, LinkedIn, iMessage) cache previews per exact URL and reject relative `og:image` paths.
  - Search engines consolidate authority onto one canonical URL (`<link rel="canonical">`).
  - Client-side `localStorage` state (theme preference, dismissed first-visit hints, boot phase timing in `eridu:boot-phase-ms`) stays unified.

### 1.2 Static Architecture Footprint

The production viewer build (`viewer/dist/`) is 100% static with no runtime backend database:

| Artifact | Path in `viewer/dist/` | Measured Size | Delivery Strategy |
| --- | --- | --- | --- |
| Entry HTML + inline Dawn Arrival | `index.html` | ~15 KB | `max-age=0, must-revalidate` + Edge OG meta rewrite |
| Content-hashed JS / CSS / Web Workers | `assets/*` | ~2.1 MB total (lazy-split) | `max-age=31536000, immutable` |
| Self-hosted WOFF2 typography | `fonts/*.woff2` | ~180 KB | `max-age=31536000, immutable`, same-origin only |
| Dawn OG social cards (`1200x630`) | `brand/og/og-{home,ep1,research,explore}.{png,svg}` | `10.2-15.6 KB` SVG / `68.5-154.9 KB` PNG | `max-age=86400, stale-while-revalidate=604800` |
| Launch corpus JSON (`199` runs) | `corpus/eridu-all-runs-corpus.json` | `797 KB` raw (~110 KB Brotli) | `max-age=3600, stale-while-revalidate=86400` |
| Episode 1 manifest + captions | `episodes/ep1.{json,vtt}`, `ep1-cue-sheet.csv`, `ep1-chapters-index.json` | `35 KB` combined | `max-age=3600, stale-while-revalidate=86400` |
| Episode 1 fast-start `.epack` (18 key days) | `episodes/ep1-faststart.epack` | `2.31 MB` gzip-9 (`0.61 MB` Brotli-9) | `application/octet-stream`, `max-age=31536000, immutable` |
| Full 100-day `.epack` packs (optional) | `packs/*.epack` | `12.04 MB` gzip-9 (`2.06 MB` Brotli-9) for `astra-castle-n20-02` | Host core packs on Pages/Netlify; offload 199-run archive to Cloudflare R2 if desired |
| Static runner capability stub | `api/capabilities`, `runs.json` | `< 1 KB` | Auto-emitted by `vite.config.ts` (`localRunner: false`) |

---

## 2. Production Build & Pre-Deploy Checklist

Run all commands from `viewer/` before every production release:

```bash
# 1. Regenerate Dawn 1200x630 OG cards (SVG + PNG) from live corpus & ep1.json
node scripts/generate-og-cards.mjs

# 2. Verify Episode 1 manifest against replay archive (69/69 checks)
ERIDU_REPLAY_ROOT=C:/Users/astro/Desktop/Eridu-e11/runs node scripts/verify-episode.mjs public/episodes/ep1.json

# 3. Typecheck and run unit tests (including platform-seo.test.ts and corpus-facts.test.ts)
npm run typecheck
npm test

# 4. Build standalone root-domain bundle with absolute VITE_SITE_URL
VITE_SITE_URL=https://openeridu.org VITE_BASE_PATH=/ npm run build
```

For a **subpath deployment** (for example staging at `https://example.com/openeridu/`), set both variables together so Vite rewrites asset paths and `%VITE_SITE_URL%` consistently:

```bash
VITE_SITE_URL=https://example.com/openeridu VITE_BASE_PATH=/openeridu/ npm run build
```

> **Check `viewer/dist/index.html` after build:** Confirm `%VITE_SITE_URL%` does not appear anywhere in the built HTML, and verify `og:image` and `twitter:image` begin with `https://`.

---

## 3. DNS Cutover Guide (Cloudflare DNS & Netlify DNS)

### 3.1 Pre-Cutover Preparation (24 Hours Before Launch)

1. Lower the TTL on existing apex (`@`) and `www` DNS records at your registrar to **`300` seconds** (5 minutes).
2. Deploy to a preview URL first (`*.pages.dev` or `*.netlify.app`) and run the Section 8 verification script against the preview host.
3. Confirm SSL certificate issuance readiness (no conflicting `CAA` records blocking Let's Encrypt or Google Trust Services).

### 3.2 Option A: Cloudflare Pages + Cloudflare DNS (Recommended)

Cloudflare provides native CNAME flattening at the apex, automatic Brotli compression, HTTP/3 (QUIC), R2 egress-free storage for large `.epack` archives, and zero-cold-start Pages Functions (`HTMLRewriter`) for dynamic per-route OG tags.

1. **Connect repository in Cloudflare Pages:**
   - **Root directory:** `viewer`
   - **Build command:** `node scripts/generate-og-cards.mjs && npm run build`
   - **Build output directory:** `dist`
   - **Environment variables (Production):**
     - `NODE_VERSION` = `24`
     - `VITE_SITE_URL` = `https://openeridu.org` (replace with your purchased domain)
     - `VITE_BASE_PATH` = `/`
2. **Add custom domain** (`openeridu.org` and `www.openeridu.org`) in Pages > Custom domains.
3. **DNS records (Cloudflare DNS, Proxied orange cloud ON):**
   - `CNAME` `@` -> `<project-name>.pages.dev` (Cloudflare flattens apex automatically)
   - `CNAME` `www` -> `<project-name>.pages.dev`
4. **SSL/TLS & Edge settings:**
   - **SSL/TLS encryption mode:** `Full (strict)`
   - **Always Use HTTPS:** `On`
   - **Automatic HTTPS Rewrites:** `On`
   - **Minimum TLS Version:** `TLS 1.2`
   - **HTTP/3 (with QUIC):** `On`
   - **Brotli:** `On`
   - **HSTS:** Enable `max-age=31536000; includeSubDomains; preload` once HTTPS is confirmed on apex and `www`.
5. **Apex Redirect Rule (Rules > Redirect Rules):**
   - Match: `http.host eq "www.openeridu.org"`
   - Type: Dynamic `301` -> `concat("https://openeridu.org", http.request.uri.path)` with **Preserve query string = ON**.

### 3.3 Option B: Netlify + Netlify DNS (or External Registrar)

1. **Site settings in Netlify:**
   - **Base directory:** `viewer`
   - **Build command:** `node scripts/generate-og-cards.mjs && npm run build`
   - **Publish directory:** `viewer/dist`
   - **Environment variables:**
     - `NODE_VERSION` = `24`
     - `VITE_SITE_URL` = `https://openeridu.org`
     - `VITE_BASE_PATH` = `/`
2. **DNS records (if keeping an external DNS registrar instead of Netlify DNS):**
   - Apex `@`: `A` record -> `75.2.60.5` (Netlify load balancer) or `ALIAS`/`ANAME` -> `apex-loadbalancer.netlify.com`
   - Subdomain `www`: `CNAME` -> `<site-name>.netlify.app`
   - Set **Primary domain** to `openeridu.org` in Netlify Domain Management (Netlify automatically serves a `301` from `www` to apex and provisions Let's Encrypt TLS).

---

## 4. SPA Routing, Subpath Redirects & Legacy Link Preservation

Open Eridu routes all five rooms over one persistent WebGL canvas using query parameters (`share-link.ts` + `screens.ts`):

- `/` or `/?screen=home` -> Home front door
- `/?screen=watch&ep=1&ch=3&t=41` -> Watch room (Episode 1/2/3, chapter, second)
- `/?screen=explore&run=astra-castle-n20-02&day=45&lens=trade` -> Explore observatory
- `/?run=astra-castle-n20-02&day=167&era=act2` -> Legacy deep link (auto-opens Explore)
- `/?screen=research` -> Research figures & 9 Model Cards
- `/?screen=studio` -> Creator Studio

### 4.1 Critical Asset-Shadowing Rule

Never rewrite missing static binary assets (`/assets/*`, `/episodes/*`, `/packs/*`, `/corpus/*`, `/brand/*`, `/fonts/*`, `/sky/*`) to `index.html` with status `200`. Returning HTML when `run-adapter.ts` fetches an `.epack` or `.json` file causes silent JSON/gzip parse errors instead of clean `404` error handling.

### 4.2 Netlify `netlify.toml` (Redirects, Vanity Paths, Headers & Edge Function)

Place at the repository root (or inside `viewer/netlify.toml` if base directory is `viewer`):

```toml
[build]
  base = "viewer"
  command = "node scripts/generate-og-cards.mjs && npm run build"
  publish = "dist"

[build.environment]
  NODE_VERSION = "24"
  VITE_SITE_URL = "https://openeridu.org"
  VITE_BASE_PATH = "/"

# 1. Force apex canonical host (preserve query strings)
[[redirects]]
  from = "https://www.openeridu.org/*"
  to = "https://openeridu.org/:splat"
  status = 301
  force = true

# 2. Clean vanity paths -> canonical query routes
[[redirects]]
  from = "/watch"
  to = "/?screen=watch&ep=1"
  status = 302
[[redirects]]
  from = "/watch/:ep"
  to = "/?screen=watch&ep=:ep"
  status = 302
[[redirects]]
  from = "/explore"
  to = "/?screen=explore"
  status = 302
[[redirects]]
  from = "/research"
  to = "/?screen=research"
  status = 302
[[redirects]]
  from = "/studio"
  to = "/?screen=studio"
  status = 302

# 3. Never shadow missing static assets with HTML
[[redirects]]
  from = "/assets/*"
  to = "/404.html"
  status = 404
[[redirects]]
  from = "/episodes/*"
  to = "/404.html"
  status = 404
[[redirects]]
  from = "/packs/*"
  to = "/404.html"
  status = 404
[[redirects]]
  from = "/corpus/*"
  to = "/404.html"
  status = 404
[[redirects]]
  from = "/brand/*"
  to = "/404.html"
  status = 404
[[redirects]]
  from = "/fonts/*"
  to = "/404.html"
  status = 404

# 4. SPA fallback for unknown client paths
[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200

# 5. Dynamic route-aware Open Graph / Twitter / JSON-LD injector for social crawlers
[[edge_functions]]
  path = "/"
  function = "og-meta"
```

### 4.3 Cloudflare Pages `_redirects` (`viewer/public/_redirects`)

Cloudflare Pages serves static files before evaluating `_redirects`, so real files in `assets/`, `episodes/`, `packs/`, `corpus/`, `brand/`, and `fonts/` are served directly:

```text
/watch           /?screen=watch&ep=1      302
/watch/:ep       /?screen=watch&ep=:ep    302
/explore         /?screen=explore         302
/research        /?screen=research        302
/studio          /?screen=studio          302
```

(On Cloudflare Pages, omit a catch-all `/* /index.html 200` rule if you rely on query-param routes `/` + `/?screen=...`, because Cloudflare Pages automatically serves `index.html` at `/` while returning true HTTP `404` for missing files under `/episodes/*`, `/packs/*`, and `/brand/*`!)

---

## 5. Absolute Open Graph & Route-Aware Social Previews

### 5.1 Fixing the Relative-URL & SPA Crawler Bug Permanently

Two failure modes break social previews on static SPAs:

1. **Relative image URLs** (`./brand/og/og-home.png` or `/brand/og/og-home.png`) or unresolved `%VITE_SITE_URL%` templates fail silently in X/Twitter, Discord, LinkedIn, and iMessage crawlers.
2. **Single static `index.html`** shows the same Home card even when someone shares Episode 1 (`/?screen=watch&ep=1&ch=3&t=41`), Research (`/?screen=research`), or a specific civilization (`/?run=astra-castle-n20-02&day=45&lens=trade`).

`viewer/src/prototype/platform-seo.ts` solves both permanently:

- `normalizeSiteUrl()` rejects relative paths, protocol-relative URLs, and `%VITE_SITE_URL%` placeholders, guaranteeing `https://...` absolute URLs on `canonicalUrl`, `og:url`, `og:image`, `twitter:image`, and JSON-LD.
- `resolvePlatformSeoFromSearch(request.url, { siteUrl, imageFormat: "png" })` produces exact route-specific `<title>`, `<meta name="description">`, `og:*`, `twitter:*`, and `<script id="eridu-jsonld">` tags for `home`, `watch` (Episodes 1/2/3 + chapter titles), `explore` (run/day/lens + Act II Day 100 honesty notice), `research` (figures 00-06 + model cards), and `studio`.
- `viewer/scripts/generate-og-cards.mjs` produces all four Dawn `1200x630` cards (`og-home`, `og-ep1`, `og-research`, `og-explore`) in both vector `.svg` and crawler-compatible `.png` under `viewer/public/brand/og/`.

### 5.2 Cloudflare Pages Function (`functions/index.ts` with `HTMLRewriter`)

Drop this Pages Function at the repo root (`functions/index.ts`) to rewrite `<head>` metadata dynamically at the Cloudflare edge on every request to `/` with zero client latency:

```ts
import {
  renderHeadTagsHtml,
  resolvePlatformSeoFromSearch,
} from "../viewer/src/prototype/platform-seo";

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  VITE_SITE_URL?: string;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const response = await context.env.ASSETS.fetch(context.request);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return response;

  const siteUrl = context.env.VITE_SITE_URL || new URL(context.request.url).origin;
  const seo = resolvePlatformSeoFromSearch(context.request.url, {
    siteUrl,
    imageFormat: "png",
  });
  const injectedHead = renderHeadTagsHtml(seo);

  return new HTMLRewriter()
    .on("title", { element(el) { el.remove(); } })
    .on('link[rel="canonical"]', { element(el) { el.remove(); } })
    .on('meta[name="description"], meta[name="theme-color"], meta[name="robots"]', {
      element(el) { el.remove(); },
    })
    .on('meta[property^="og:"], meta[name^="twitter:"]', {
      element(el) { el.remove(); },
    })
    .on('script#eridu-jsonld[type="application/ld+json"]', {
      element(el) { el.remove(); },
    })
    .on("head", {
      element(el) {
        el.prepend(`\n${injectedHead}\n`, { html: true });
      },
    })
    .transform(response);
};
```

### 5.3 Netlify Edge Function (`netlify/edge-functions/og-meta.ts`)

```ts
import type { Context } from "https://edge.netlify.com";
import {
  renderHeadTagsHtml,
  resolvePlatformSeoFromSearch,
} from "../../viewer/src/prototype/platform-seo.ts";

export default async function handler(request: Request, context: Context) {
  const response = await context.next();
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return response;

  const siteUrl = Deno.env.get("VITE_SITE_URL") || new URL(request.url).origin;
  const seo = resolvePlatformSeoFromSearch(request.url, {
    siteUrl,
    imageFormat: "png",
  });

  const html = await response.text();
  const stripped = html
    .replace(/<title>[\s\S]*?<\/title>/gi, "")
    .replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi, "")
    .replace(/<meta\b[^>]*name=["'](?:description|theme-color|robots|twitter:[^"']+)["'][^>]*>/gi, "")
    .replace(/<meta\b[^>]*property=["']og:[^"']+["'][^>]*>/gi, "")
    .replace(/<script\b[^>]*id=["']eridu-jsonld["'][^>]*>[\s\S]*?<\/script>/gi, "");

  const rewritten = stripped.replace(/<head([^>]*)>/i, `<head$1>\n${renderHeadTagsHtml(seo)}\n`);
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("vary", "Accept-Encoding");
  return new Response(rewritten, { status: response.status, headers });
}
```

---

## 6. CDN Cache Headers & `.epack` Binary Delivery

### 6.1 How `.epack` Compression Works in `run-adapter.ts`

`viewer/src/prototype/run-adapter.ts` (`decodeGzipOrJson`, lines 654-660) inspects the first two bytes of every fetched `.epack` payload for the gzip magic header (`0x1f 0x8b`) and decompresses via `DecompressionStream("gzip")` inside the Web Worker when gzipped, or parses UTF-8 JSON directly if already decompressed.

**Key CDN rules for `.epack` files:**

1. Serve `.epack` with `Content-Type: application/octet-stream` and **do not** force an extra `Content-Encoding: gzip` header on pre-gzipped `.epack` files unless your origin intentionally stores raw uncompressed JSON. Leaving `.epack` as `application/octet-stream` avoids double-compression CPU overhead at the CDN edge while allowing the viewer's Web Worker to stream-decompress `ep1-faststart.epack` (`2.31 MB` gzip-9 -> `23.91 MB` raw frames) off the main thread without blocking Arrival animation frames.
2. Pair `Cache-Control: public, max-age=31536000, immutable` with content-versioned pack URLs (or append `?sha=<first8>` from `ep1-chapters-index.json` when repacking) so repeat visits achieve `0 ms` network fetch from browser/CDN cache.
3. **Optional Cloudflare R2 archive bucket for all 199 full `.epack` runs:** Cloudflare Pages enforces a `25 MiB` per-file cap (all individual `.epack` files including Day 100 `astra-castle-n20-02` at `12.04 MB` fit under `25 MiB`), while hosting all 199 runs in one repo would exceed Git limits. Mount an R2 custom domain (e.g. `https://packs.openeridu.org` or same-origin Worker route `/packs/*`) with `Cache-Control: public, max-age=31536000, immutable` and `Access-Control-Allow-Origin: https://openeridu.org`.

### 6.2 Complete `_headers` File (Cloudflare Pages `viewer/public/_headers` & Netlify)

```text
/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
  Cross-Origin-Opener-Policy: same-origin
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests

/index.html
  Cache-Control: public, max-age=0, must-revalidate

/
  Cache-Control: public, max-age=0, must-revalidate

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/fonts/*
  Cache-Control: public, max-age=31536000, immutable

/episodes/*.epack
  Content-Type: application/octet-stream
  Cache-Control: public, max-age=31536000, immutable

/packs/*.epack
  Content-Type: application/octet-stream
  Cache-Control: public, max-age=31536000, immutable

/episodes/*.json
  Cache-Control: public, max-age=3600, stale-while-revalidate=86400

/episodes/*.vtt
  Content-Type: text/vtt; charset=utf-8
  Cache-Control: public, max-age=3600, stale-while-revalidate=86400

/episodes/*.csv
  Content-Type: text/csv; charset=utf-8
  Cache-Control: public, max-age=3600, stale-while-revalidate=86400

/corpus/*
  Cache-Control: public, max-age=3600, stale-while-revalidate=86400

/brand/og/*
  Cache-Control: public, max-age=86400, stale-while-revalidate=604800
  X-Robots-Tag: all

/sky/*
  Cache-Control: public, max-age=604800, stale-while-revalidate=2592000
```

> **Note for `netlify.toml`:** Netlify reads `viewer/dist/_headers` directly (copied from `viewer/public/_headers` by Vite), so maintaining one canonical `viewer/public/_headers` file works identically on both Netlify and Cloudflare Pages.

---

## 7. Zero-Third-Party-Font CSP Architecture

Open Eridu enforces **zero third-party network calls** on first paint (Blueprint §6 & Launch Gate Checklist):

| CSP Directive | Value | Why It Is Set This Way |
| --- | --- | --- |
| `default-src` | `'self'` | Blocks any accidental third-party script, beacon, CDN, or font fetch by default. |
| `font-src` | `'self'` | Strictly allows only self-hosted WOFF2 fonts under `/fonts/` (`Newsreader`, `Inter`, `IBM Plex Mono`). Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`) are deliberately omitted so any regression fails loudly in DevTools and CDP audits. |
| `script-src` | `'self'` | Permits only Vite-built same-origin ES modules (plus JSON-LD `<script type="application/ld+json">`, which is non-executable data and allowed under `script-src 'self'`). |
| `style-src` | `'self' 'unsafe-inline'` | Allows the inline `<style id="arrival-critical">` block in `index.html` and dynamic CSS custom properties on the Arrival veil without blocking `0 ms` first paint. To remove `'unsafe-inline'` later, compute the SHA-256 hash of `#arrival-critical` during `vite build` and replace `'unsafe-inline'` with `'sha256-...'`. |
| `img-src` | `'self' data: blob:` | Supports same-origin PBR/sky textures (`public/sky/cloud-field.png`), inline SVG archival cotton-rag data URIs (`tokens.css` `--atlas-grain`), and Photo Mode canvas `blob:` downloads. |
| `worker-src` | `'self' blob:` | Required for Vite-bundled module Web Workers (`courts.worker.ts`, `day.worker.ts`) that compute road geometry and `.epack` decoding off the main thread. |
| `connect-src` | `'self'` | Allows same-origin `fetch()` for `corpus/eridu-all-runs-corpus.json`, `episodes/ep1.json`, and `.epack` streams. If you offload `/packs/*` to a separate R2 subdomain (`https://packs.openeridu.org`), append that exact origin to `connect-src`. |
| `media-src` | `'self' blob:` | Procedural Web Audio (`soundscape.ts`, `dawn-sting.ts`) runs strictly via Web Audio API oscillators/filters; `blob:` supports optional local VO stems or future cinema audio capture. |
| `frame-ancestors` | `'none'` | Prevents clickjacking embeds (pair with `X-Frame-Options: DENY`). |

---

## 8. Post-Cutover Live Verification Commands

Run these checks immediately after DNS cutover (replace `https://openeridu.org` with your production domain):

```bash
# 1. Verify HTTPS apex & www -> apex 301 redirect preserving query string
curl -sI "https://www.openeridu.org/?screen=watch&ep=1&ch=3&t=41" | grep -iE "^HTTP/|^location:"

# 2. Verify Home route absolute OG image & zero relative URLs or %VITE_SITE_URL%
curl -sA "Twitterbot/1.0" "https://openeridu.org/" | grep -iE "og:title|og:image|twitter:image|canonical|application/ld\+json"

# 3. Verify Episode 1 dynamic OG card and absolute PNG URL
curl -sA "Discordbot/2.0" "https://openeridu.org/?screen=watch&ep=1&ch=3&t=41" | grep -iE "og:title|og:description|og:image"

# 4. Verify all four 1200x630 Dawn OG cards return HTTP 200 with image/png and cache headers
for card in og-home og-ep1 og-research og-explore; do
  curl -sI "https://openeridu.org/brand/og/${card}.png" | grep -iE "^HTTP/|^content-type:|^cache-control:"
done

# 5. Verify .epack binary headers and immutable cache
curl -sI "https://openeridu.org/episodes/ep1-faststart.epack" | grep -iE "^HTTP/|^content-type:|^cache-control:|^content-length:"

# 6. Verify strict zero-third-party-font CSP and HSTS on /
curl -sI "https://openeridu.org/" | grep -iE "content-security-policy|strict-transport-security|cache-control"

# 7. Verify missing static asset returns 404 (not SPA index.html 200)
curl -sI "https://openeridu.org/episodes/does-not-exist.epack" | head -n 5
```

### Rollback Protocol

1. **Instant artifact rollback:** Both Cloudflare Pages (Deployments > Rollback to previous deployment) and Netlify (Deploys > Publish deploy) revert `dist/` atomically in under 5 seconds without touching DNS.
2. **Escape hatch for coastal QA comparison:** During transition validation only, `/?world=valley` remains an unlisted query flag until the valley plan is retired post-launch.
3. **Social card cache busting:** After updating any `og-*.png` card, re-scrape via X Card Validator / Facebook Sharing Debugger / LinkedIn Post Inspector (or append `?v=12.3.4` to `resolveOgCardUrl` if an external platform caches aggressively).
