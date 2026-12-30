//! A plain complex FFT for one fixed size, a power of two.
use std::f64::consts::TAU;

pub struct Fft {
    size: usize,
    /// cos and sin for each stage, one after another.
    turns: Vec<(f32, f32)>,
    swaps: Vec<(u32, u32)>,
}

impl Fft {
    pub fn new(size: usize) -> Fft {
        assert!(size.is_power_of_two() && size > 1);
        let bits = size.trailing_zeros();
        let swaps = (0..size as u32)
            .map(|at| (at, at.reverse_bits() >> (32 - bits)))
            .filter(|(a, b)| a < b)
            .collect();
        let mut turns = Vec::with_capacity(size - 1);
        let mut half = 1;
        while half < size {
            for k in 0..half {
                let angle = -TAU * k as f64 / (2 * half) as f64;
                turns.push((angle.cos() as f32, angle.sin() as f32));
            }
            half *= 2;
        }
        Fft { size, turns, swaps }
    }

    pub fn forward(&self, re: &mut [f32], im: &mut [f32]) {
        assert!(re.len() == self.size && im.len() == self.size);
        for &(a, b) in &self.swaps {
            re.swap(a as usize, b as usize);
            im.swap(a as usize, b as usize);
        }
        let mut half = 1;
        let mut from = 0;
        while half < self.size {
            let turns = &self.turns[from..from + half];
            for (re, im) in re.chunks_exact_mut(2 * half).zip(im.chunks_exact_mut(2 * half)) {
                let (re_a, re_b) = re.split_at_mut(half);
                let (im_a, im_b) = im.split_at_mut(half);
                for ((((ra, rb), ia), ib), &(c, s)) in re_a.iter_mut().zip(re_b).zip(im_a).zip(im_b).zip(turns) {
                    let r = *rb * c - *ib * s;
                    let i = *rb * s + *ib * c;
                    *rb = *ra - r;
                    *ib = *ia - i;
                    *ra += r;
                    *ia += i;
                }
            }
            from += half;
            half *= 2;
        }
    }

    /// Not divided by the size.
    pub fn back(&self, re: &mut [f32], im: &mut [f32]) {
        self.forward(im, re);
    }
}

#[cfg(test)]
mod tests {
    use super::Fft;

    #[test]
    fn matches_the_definition_and_comes_back() {
        let n = 64;
        let re: Vec<f32> = (0..n).map(|i| ((i * 37 % 11) as f32) - 5.0).collect();
        let im: Vec<f32> = (0..n).map(|i| ((i * 13 % 7) as f32) - 3.0).collect();
        let (mut a, mut b) = (re.clone(), im.clone());
        let fft = Fft::new(n);
        fft.forward(&mut a, &mut b);
        for k in 0..n {
            let (mut r, mut i) = (0.0f64, 0.0f64);
            for t in 0..n {
                let (s, c) = (-std::f64::consts::TAU * (k * t % n) as f64 / n as f64).sin_cos();
                r += re[t] as f64 * c - im[t] as f64 * s;
                i += re[t] as f64 * s + im[t] as f64 * c;
            }
            assert!((a[k] as f64 - r).abs() < 1e-3 && (b[k] as f64 - i).abs() < 1e-3);
        }
        fft.back(&mut a, &mut b);
        for t in 0..n {
            assert!((a[t] / n as f32 - re[t]).abs() < 1e-4 && (b[t] / n as f32 - im[t]).abs() < 1e-4);
        }
    }
}
