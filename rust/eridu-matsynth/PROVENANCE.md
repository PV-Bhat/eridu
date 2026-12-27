# ERiDU Roman material baker

The independent Cargo workspace pins [xirtus/Matsynth at 5a34614fb7f1a9ef6c55a04848bae5c9c2a77e18](https://github.com/xirtus/Matsynth/tree/5a34614fb7f1a9ef6c55a04848bae5c9c2a77e18) as an unmodified CPU-only Git dependency. No GPU feature is enabled. The complete upstream license is in [MPL-2.0.txt](MPL-2.0.txt).

> This Source Code Form is subject to the terms of the Mozilla Public
> License, v. 2.0. If a copy of the MPL was not distributed with this
> file, You can obtain one at https://mozilla.org/MPL/2.0/.

The notice above applies to Matsynth. The ERiDU recipes call its public API. The upstream Windows smoke build used a shallow checkout under the ignored target directory with an empty workspace table added to the checkout's Cargo manifest to isolate it from the parent workspace. The actual dependency comes from the pinned Git revision.

## Reproduce from the repository root

Use Rust 1.95 or later with Cargo on PATH, Node and the viewer's installed Sharp dependency. The first Cargo build fetches the locked dependencies. Subsequent builds work offline with a populated Cargo cache.

```powershell
cargo build --release --locked --manifest-path rust/eridu-matsynth/Cargo.toml
cargo test --release --locked --manifest-path rust/eridu-matsynth/Cargo.toml
rust/eridu-matsynth/target/release/eridu-matsynth.exe --masters-only
node viewer/scripts/optimize-textures.mjs
node rust/eridu-matsynth/sheet.mjs path/to/sheet.jpg
```

Running the executable without arguments combines the bake and delivery steps. The optimizer bootstraps the bake if the six generated materials are missing. Re-run the baker after editing recipes. The six lossless RGB and RGBA PNG pairs plus their filtered levels and byte manifest stay under `target/masters` so Vite does not ship them. The 1024 px master pair is `<id>_albedo.png` and `<id>_normal_roughness.png`. The two filtered pairs add `_512` or `_256` before the extension.

For a custom bake, supply `--masters-only DIR`. Pairs in `viewer/public/textures/roman-baked/masters/` take priority, using the same master filenames. Include a matching master manifest to preserve source, tile scale and seed. Public overrides are filtered directly from the 1024 px PNGs. Remove overrides from deployment staging if they are only needed for authoring.

## Material sources

| Loader ID | Seed | Tile side (m) | Formation |
|---|---:|---:|---|
| travertine_ashlar | 753 | 2.4 | Ashlar bond with chipped edges, elongated voids and bedding |
| harbor_quay_ashlar | 241 | 3.2 | Dressed ashlar with a periodic tide band, salt deposits and moss |
| coastal_rock | 312 | 4 | Rock fracture families with horizontal bedding, weathered crust and chips |
| roman_brick | 117 | 1.44 | Thin fired-clay courses, warm lime joints and kiln variation |
| roman_flagstone | 509 | 2.8 | Mixed stone setts with domed crowns and granular ground in joints |
| stucco_plaster | 79 | 2 | Lime plaster over ashlar with trowel relief and exposed patches |

These are authored physical parameters, not measurements of excavated surfaces. No source scans were added. Matsynth's masonry and rock generators already apply height cavity terms. No second luminance-based darkening is applied. Roughness is the perceptual PBR parameter in linear alpha. Decode normals without color conversion or alpha premultiplication and normalize after sampling. Both filtered levels integrate directly over the master, using linear-light color, the direction of the mean normal and a GGX approximation to Toksvig compensation. With mean normal length L, roughness is the fourth root of mean r⁴ plus (1 − L) / L, clamped to unity.

The remaining 21 materials reuse the repository's original Roman WebPs. Their seeds and physical scales are unknown. Their roughness comes from the viewer's calibrated layer values, local normal slope and unresolved variance. The legacy input manifest records the original byte sizes and calibration. The delivery manifest identifies the source for every layer, both tiers, both codecs and all encoded byte counts.

## Removal audit

The tracked repository search and viewer source, script, test, HTML, manifest and documentation checks found two blockers. The actual test directory is `viewer/test/`. The release validator is `viewer/scripts/validate-public-release.mjs`.

* `viewer/scripts/build-pbr-maps.py` explicitly names all 17 Sumerpunk PNG outputs (15,940,145 bytes). This is a generator reference, not evidence of runtime use.
* `.github/workflows/verify-city-submission.yml` requires HTTP 200 responses for all three legacy skybox JPEGs (633,459 bytes).

The zero-reference deletion rule leaves both groups intact. Reclaimed bytes are zero.
