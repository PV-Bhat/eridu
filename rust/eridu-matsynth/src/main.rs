mod filter;
mod recipes;
use serde_json::json;
use std::{env, fs, path::Path, process::Command};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = env::args().skip(1).collect();
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let cache = root.join("target/masters");
    let mut encode = true;
    let out = match args.as_slice() {
        [] => cache,
        [arg] if arg == "--masters-only" => {
            encode = false;
            cache
        }
        [arg, dir] if arg == "--masters-only" => {
            encode = false;
            dir.into()
        }
        [arg] if arg == "--help" => {
            println!(
                "eridu-matsynth [--masters-only [DIR]]\nDefault: bake lossless masters and encode the full viewer library."
            );
            return Ok(());
        }
        _ => return Err("Usage: eridu-matsynth [--masters-only [DIR]]".into()),
    };
    fs::create_dir_all(&out)?;
    let mut materials = serde_json::Map::new();
    let package = include_str!("../Cargo.toml");
    let rev = package
        .split_once("rev = \"")
        .unwrap()
        .1
        .split('"')
        .next()
        .unwrap();
    for (id, seed) in recipes::RECIPES {
        let m = recipes::grow(id, seed);
        let normals = m.normals();
        let mut files = serde_json::Map::new();
        for size in [recipes::N, 512, 256] {
            let (rgb, rgba) = filter::mip(&m, &normals, size);
            let suffix = if size == recipes::N {
                String::new()
            } else {
                format!("_{size}")
            };
            let a = format!("{id}_albedo{suffix}.png");
            let n = format!("{id}_normal_roughness{suffix}.png");
            rgb.save(out.join(&a))?;
            rgba.save(out.join(&n))?;
            for name in [a, n] {
                files.insert(name.clone(), json!(fs::metadata(out.join(name))?.len()));
            }
        }
        let meters: f64 = m.size_m.to_string().parse()?;
        materials.insert(
            id.into(),
            json!({"seed":seed,"tileMeters":meters,"bytes":files}),
        );
        println!("{id}  seed {seed}  {} m  1024 / 512 / 256", m.size_m);
    }
    let manifest = json!({"materials": materials, "packedRoughnessInAlpha":true,
        "resolutions":{"master":1024,"hero":512,"base":256},
        "upstream":{"url":"https://github.com/xirtus/Matsynth","commit":rev,"license":"MPL-2.0"}});
    fs::write(
        out.join("manifest.json"),
        serde_json::to_string_pretty(&manifest)?,
    )?;
    if encode
        && !Command::new("node")
            .arg(root.join("../../viewer/scripts/optimize-textures.mjs"))
            .status()?
            .success()
    {
        return Err("viewer encoding failed".into());
    }
    Ok(())
}
