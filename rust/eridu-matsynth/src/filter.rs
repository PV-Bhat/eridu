use image::{RgbImage, RgbaImage};
use matsynth::material::{Material, to_srgb};

fn byte(x: f32) -> u8 {
    (255.0 * x.clamp(0.0, 1.0)).round() as u8
}

// Toksvig variance from the length of the *un-normalized* mean. For
// perceptual GGX roughness r, alpha = r², so add variance to mean r⁴.
fn resolve(mean: [f32; 3], r4: f32) -> ([f32; 3], f32) {
    let len = mean.iter().map(|x| x * x).sum::<f32>().sqrt();
    if len < 1e-6 {
        return ([0., 0., 1.], 1.);
    }
    let variance = (1. - len).max(0.) / len;
    (mean.map(|v| v / len), (r4 + variance).min(1.).sqrt().sqrt())
}

// Integrate each footprint from the original float fields. Cascading through
// RGBA8 or treating the roughness as opacity would bias the result.
pub fn mip(m: &Material, normals: &[[f32; 3]], side: usize) -> (RgbImage, RgbaImage) {
    assert_eq!(m.n % side, 0);
    let stride = m.n / side;
    let weight = 1. / (stride * stride) as f32;
    let mut color = Vec::with_capacity(side * side * 3);
    let mut packed = Vec::with_capacity(side * side * 4);
    for y in (0..m.n).step_by(stride) {
        for x in (0..m.n).step_by(stride) {
            let mut rgb = [0.; 3];
            let mut v = [0.; 3];
            let mut r4 = 0.;
            for j in y..y + stride {
                for k in x..x + stride {
                    let i = j * m.n + k;
                    for c in 0..3 {
                        rgb[c] += m.albedo[i][c] * weight;
                        v[c] += normals[i][c] * weight;
                    }
                    r4 += m.rough.d[i].powi(4) * weight;
                }
            }
            let (n, r) = resolve(v, r4);
            color.extend(rgb.map(|c| byte(to_srgb(c))));
            packed.extend(n.map(|c| byte(c * 0.5 + 0.5)));
            packed.push(byte(r));
        }
    }
    let n = side as u32;
    (
        RgbImage::from_raw(n, n, color).unwrap(),
        RgbaImage::from_raw(n, n, packed).unwrap(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn flat_normals_preserve_finish() {
        let (n, r) = resolve([0., 0., 1.], 0.35_f32.powi(4));
        assert_eq!(n, [0., 0., 1.]);
        assert!((r - 0.35).abs() < 1e-6);
    }
    #[test]
    fn opposing_slopes_broaden_highlights() {
        let (n, r) = resolve([0., 0., 0.9], 0.4_f32.powi(4));
        assert_eq!(n, [0., 0., 1.]);
        assert!(r > 0.6 && r < 0.7);
    }
    #[test]
    fn linear_light_mip_keeps_roughness_separate() {
        use matsynth::field::Field;
        let m = Material {
            n: 2,
            size_m: 1.,
            albedo: vec![[1.; 3], [0.; 3], [1.; 3], [0.; 3]],
            height: Field::new(2, 0.),
            rough: Field {
                n: 2,
                d: vec![0., 1., 0., 1.],
            },
        };
        let (a, n) = mip(&m, &[[0., 0., 1.]; 4], 1);
        assert_eq!(a.as_raw(), &[188, 188, 188]);
        assert_eq!(n.as_raw(), &[128, 128, 255, 214]);
    }
}
