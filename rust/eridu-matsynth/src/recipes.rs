use matsynth::{
    ground,
    masonry::{self, MasonryParams},
    material::Material,
    noise::{fbm, fbm_aniso, lerp, lerp3, smooth},
    rock,
};
use std::f32::consts::TAU;

pub const N: usize = 1024;
pub const RECIPES: [(&str, u64); 6] = [
    ("travertine_ashlar", 753),
    ("harbor_quay_ashlar", 241),
    ("coastal_rock", 312),
    ("roman_brick", 117),
    ("roman_flagstone", 509),
    ("stucco_plaster", 79),
];

fn cliff(seed: u64) -> Material {
    let mut p = rock::rock_face(seed);
    p.size_m = 4.;
    p.sets[0].angle = 0.035;
    p.sets[0].spread = 0.055;
    p.sets[0].count = 9;
    p.sets[1].angle = 1.27;
    p.sets[1].count = 17;
    p.sets[2].angle = -0.15;
    p.sets[2].count = 30;
    p.chips = 165.;
    p.rough_amp = 0.018;
    p.rock = [
        [0.085, 0.082, 0.079],
        [0.29, 0.255, 0.19],
        [0.53, 0.46, 0.35],
    ];
    p.chip = [[0.19, 0.17, 0.145], [0.47, 0.41, 0.33]];
    let mut m = rock::grow(&p, N);
    for i in 0..N * N {
        let (u, v) = uv(i);
        let warp = fbm(u, v, 3, 4, 0.65, seed as u32);
        let bed = fbm_aniso(u, v + 0.035 * warp, 3, 43, 4, 0.64, seed as u32 + 1);
        let seam = smooth(0.10, 0.45, bed);
        m.height.d[i] += 0.009 * bed;
        // Keep the generator's split facets, but constrain the independent
        // per-channel chip jitter to the limestone and basalt palette.
        let [red, green, blue] = m.albedo[i];
        let luma = red * 0.213 + green * 0.715 + blue * 0.072;
        let limestone = [1.10 * luma, 0.99 * luma, 0.81 * luma];
        m.albedo[i] =
            lerp3(m.albedo[i], limestone, 0.76).map(|x| x * (1. + 0.33 * bed - 0.29 * seam));
        m.rough.d[i] = (m.rough.d[i] - 0.08 * seam).clamp(0.38, 0.95);
    }
    m
}

fn uv(i: usize) -> (f32, f32) {
    ((i % N) as f32 / N as f32, (i / N) as f32 / N as f32)
}

pub fn grow(id: &str, seed: u64) -> Material {
    let ashlar = masonry::ashlar(seed);
    let params = match id {
        "coastal_rock" => return cliff(seed),
        "travertine_ashlar" => MasonryParams {
            size_m: 2.4,
            courses: 6.,
            aspect: 2.1,
            irregular: 0.47,
            joint_w: 2.3,
            joint_d: 0.007,
            corner: 17.,
            dome: 0.002,
            chip: 0.54,
            rough_amp: 0.0025,
            // A narrow ramp: one pale block in this tile repeats visibly across a plaza at city distance.
            stone: [[0.49, 0.38, 0.245], [0.56, 0.455, 0.31], [0.605, 0.505, 0.36]],
            mortar: [0.40, 0.36, 0.29],
            ..ashlar
        },
        "harbor_quay_ashlar" => MasonryParams {
            size_m: 3.2,
            courses: 4.,
            aspect: 1.9,
            irregular: 0.43,
            joint_w: 4.,
            joint_d: 0.021,
            round_r: 15.,
            corner: 26.,
            wobble: 5.,
            chip: 0.91,
            rough_amp: 0.006,
            stone: [[0.21, 0.195, 0.15], [0.38, 0.33, 0.24], [0.5, 0.45, 0.34]],
            mortar: [0.14, 0.13, 0.10],
            ..ashlar
        },
        "roman_brick" => MasonryParams {
            size_m: 1.44,
            courses: 18.,
            aspect: 4.7,
            irregular: 0.31,
            joint_w: 6.4,
            joint_d: 0.0045,
            round_r: 4.5,
            dome: 0.0012,
            tilt: 0.0014,
            wobble: 1.8,
            rough_amp: 0.0018,
            chip: 0.43,
            corner: 14.,
            stone: [
                [0.27, 0.063, 0.028],
                [0.48, 0.145, 0.064],
                [0.59, 0.238, 0.113],
            ],
            mortar: [0.49, 0.36, 0.245],
            ..ashlar
        },
        "roman_flagstone" => MasonryParams {
            size_m: 2.8,
            courses: 8.,
            aspect: 1.3,
            irregular: 0.78,
            wobble: 11.,
            corner: 21.,
            joint_w: 3.5,
            joint_d: 0.013,
            round_r: 18.,
            dome: 0.011,
            tilt: 0.006,
            rough_amp: 0.004,
            chip: 0.65,
            swatches: vec![
                ([0.115, 0.112, 0.105], 4.),
                ([0.18, 0.16, 0.132], 3.),
                ([0.255, 0.225, 0.18], 2.),
                ([0.135, 0.14, 0.15], 3.),
            ],
            mortar: [0.084, 0.064, 0.045],
            ..masonry::setts(seed)
        },
        "stucco_plaster" => MasonryParams {
            size_m: 2.,
            courses: 9.,
            plaster: 0.92,
            plaster_d: 0.002,
            rough_amp: 0.0015,
            dome: 0.0015,
            joint_d: 0.003,
            corner: 17.,
            tilt: 0.001,
            plaster_col: [0.72, 0.63, 0.49],
            stone: [[0.38, 0.24, 0.15], [0.45, 0.31, 0.20], [0.54, 0.45, 0.31]],
            ..ashlar
        },
        _ => unreachable!(),
    };
    // At this upstream revision the rounded rectangle SDF is capped at
    // corner radius. A zero radius would turn the entire course into mortar.
    assert!(params.corner > params.joint_w);
    let stack = masonry::grow_stack(&params, N);
    let mut m = stack.material;
    let s = seed as u32;
    // A separate granular bed appears only between the paving stones.
    let bed = (id == "roman_flagstone").then(|| {
        let mut g = ground::forest_floor(seed);
        g.size_m = params.size_m;
        g.falls
            .retain(|f| matches!(f.kind, ground::Kind::Crumb | ground::Kind::Pebble));
        g.bed_relief = 0.002;
        g.soil = [0.125, 0.09, 0.055];
        g.soil_damp = [0.063, 0.047, 0.034];
        ground::grow(&g, N)
    });
    for i in 0..N * N {
        let (u, v) = uv(i);
        let d = stack.sdf[i];
        let h = &mut m.height.d[i];
        let c = &mut m.albedo[i];
        let r = &mut m.rough.d[i];
        let grain = fbm_aniso(u, v, 96, 164, 3, 0.6, s + 80);
        match id {
            "travertine_ashlar" => {
                let vein = fbm_aniso(u, v, 6, 56, 4, 0.7, s + 4);
                let pit = smooth(0.27, 0.53, grain + 0.3 * vein) * smooth(0., 0.008, d);
                *h -= 0.0017 * pit;
                *c = c.map(|x| x * (1. + 0.19 * vein - 0.29 * pit));
                *r += 0.10 * pit + 0.035 * vein;
            }
            "harbor_quay_ashlar" => {
                let tide = (TAU * (v - 0.72)).cos() + 0.22 * fbm(u, v, 6, 5, 0.61, s + 2);
                let joint = 1. - smooth(-0.006, 0.047, d);
                let wet = smooth(0.18, 0.80, tide);
                let salt = (1. - smooth(0., 0.19, (tide - 0.28).abs())) * (0.34 + grain).max(0.);
                let moss = joint * smooth(-0.24, 0.42, grain + fbm(u, v, 12, 4, 0.6, s + 8)) * 0.78;
                *c = lerp3(
                    c.map(|x| x * (1. - 0.30 * wet)),
                    [0.083, 0.095, 0.042],
                    moss,
                );
                *c = lerp3(*c, [0.65, 0.61, 0.52], salt.clamp(0., 0.6));
                *r = lerp(*r, 0.43, wet * 0.79 + 0.19 * joint) + 0.05 * salt;
            }
            "roman_brick" => {
                let kiln = fbm(u, v, 7, 5, 0.6, s + 9);
                *c = c.map(|x| x * (1. + 0.20 * kiln + 0.13 * grain));
                *r += 0.045 + 0.06 * grain;
            }
            "roman_flagstone" => {
                let g = bed.as_ref().unwrap();
                let joint = 1. - smooth(-0.005, 0.005, d);
                *c = lerp3(*c, g.albedo[i], joint * 0.74);
                *h += joint * g.height.d[i].clamp(-0.003, 0.003);
                let crown = smooth(0.003, 0.035, d) * smooth(-0.003, 0.009, *h);
                *r = lerp(*r, g.rough.d[i], joint) - 0.19 * crown;
            }
            "stucco_plaster" => {
                let trowel = fbm_aniso(u, v + 0.055 * (TAU * u).sin(), 8, 34, 4, 0.7, s + 75);
                *h += 0.0013 * trowel + 0.00055 * grain;
                *c = c.map(|x| x * (1. + 0.09 * trowel + 0.045 * grain));
                *r += 0.075 * trowel + 0.045 * grain - 0.055;
            }
            _ => unreachable!(),
        }
        *r = r.clamp(0.12, 0.97);
    }
    m
}
