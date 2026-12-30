//! From sound to blocks of loudness per pitch, and from the guesses of both networks back to sound.
use crate::fft::Fft;
use wasm_bindgen::prelude::*;

const SIZE: usize = 4096;
const HOP: usize = SIZE / 4;
const HALF: usize = SIZE / 2 + 1;
/// Pitches the networks know, up to 11 kHz.
pub const BINS: usize = 1024;
/// Moments per block, 11.9 seconds at 44,100 Hz.
pub const FRAMES: usize = 512;
/// Moments shared by two blocks, blended so the seam is not heard.
const SEAM: usize = 32;
/// Above 11 kHz each moment follows the highest pitches that are known.
const EDGE: usize = 128;
/// Silence before the song, so its first instant is covered as well as the rest.
const LEAD: usize = SIZE - HOP;

/// Both channels travel as the real and imaginary halves of one transform.
struct Moment {
    re: Vec<f32>,
    im: Vec<f32>,
}

#[wasm_bindgen]
pub struct Splitter {
    fft: Fft,
    window: Vec<f32>,
    /// Sound still to be measured, and how much of it was already.
    waiting: [Vec<f32>; 2],
    moments: Vec<Moment>,
    /// Share of the voice in the moments that the next block repeats.
    seam: Vec<f32>,
    /// Voice being added up, one window long.
    sum: [Vec<f32>; 2],
    /// Original sound that has not come out yet.
    song: [Vec<f32>; 2],
    /// Samples to drop at the start, then samples received and given back.
    skip: usize,
    taken: u64,
    given: u64,
    closed: bool,
}

#[wasm_bindgen]
impl Splitter {
    #[wasm_bindgen(constructor)]
    #[allow(clippy::new_without_default)]
    pub fn new() -> Splitter {
        Splitter {
            fft: Fft::new(SIZE),
            window: (0..SIZE).map(|at| (0.5 - 0.5 * (std::f64::consts::TAU * at as f64 / SIZE as f64).cos()) as f32).collect(),
            waiting: [vec![0.0; LEAD], vec![0.0; LEAD]],
            moments: Vec::with_capacity(FRAMES),
            seam: Vec::new(),
            sum: [vec![0.0; SIZE], vec![0.0; SIZE]],
            song: [Vec::new(), Vec::new()],
            skip: LEAD,
            taken: 0,
            given: 0,
            closed: false,
        }
    }

    /// Adds sound at 44,100 Hz. Take every ready block before adding more, so little is kept in memory.
    pub fn push(&mut self, left: &[f32], right: &[f32]) {
        let length = left.len().min(right.len());
        for (side, data) in [left, right].into_iter().enumerate() {
            self.waiting[side].extend_from_slice(&data[..length]);
            self.song[side].extend_from_slice(&data[..length]);
        }
        self.taken += length as u64;
    }

    /// No more sound will come.
    pub fn close(&mut self) {
        self.closed = true;
    }

    /// Loudness of the next block for the networks: left and right, moment by moment. Empty when more sound is needed.
    pub fn block(&mut self) -> Vec<f32> {
        if self.given >= self.taken {
            return Vec::new();
        }
        self.measure();
        if self.moments.len() < FRAMES {
            if !self.closed {
                return Vec::new();
            }
            for side in &mut self.waiting {
                side.resize(SIZE + HOP * FRAMES, 0.0);
            }
            self.measure();
        }
        let mut loud = vec![0.0; 2 * FRAMES * BINS];
        let (left, right) = loud.split_at_mut(FRAMES * BINS);
        for ((moment, left), right) in self.moments.iter().zip(left.chunks_exact_mut(BINS)).zip(right.chunks_exact_mut(BINS)) {
            for at in 0..BINS {
                let ((lr, li), (rr, ri)) = moment.sides(at);
                left[at] = lr.hypot(li);
                right[at] = rr.hypot(ri);
            }
        }
        loud
    }

    /// Turns both guesses for the last block into sound: voice left, voice right, music left and music right, one after another.
    pub fn split(&mut self, voice: &[f32], music: &[f32]) -> Result<Vec<f32>, JsError> {
        self.part(voice, music).map_err(JsError::new)
    }
}

impl Moment {
    /// The left and right values of one pitch.
    fn sides(&self, at: usize) -> ((f32, f32), (f32, f32)) {
        let other = (SIZE - at) % SIZE;
        let (a, b, c, d) = (self.re[at], self.im[at], self.re[other], self.im[other]);
        (((a + c) / 2.0, (b - d) / 2.0), ((b + d) / 2.0, (c - a) / 2.0))
    }
}

impl Splitter {
    /// Fills the block with as many moments as the sound received allows.
    fn measure(&mut self) {
        let mut at = 0;
        while self.moments.len() < FRAMES && self.waiting[0].len() >= at + SIZE {
            let shape = |side: &[f32]| side[at..at + SIZE].iter().zip(&self.window).map(|(a, b)| a * b).collect::<Vec<f32>>();
            let mut moment = Moment { re: shape(&self.waiting[0]), im: shape(&self.waiting[1]) };
            self.fft.forward(&mut moment.re, &mut moment.im);
            self.moments.push(moment);
            at += HOP;
        }
        for side in &mut self.waiting {
            side.drain(..at);
        }
    }

    pub fn part(&mut self, voice: &[f32], music: &[f32]) -> Result<Vec<f32>, &'static str> {
        let size = 2 * FRAMES * BINS;
        if voice.len() != size || music.len() != size || self.moments.len() != FRAMES {
            return Err("The guesses do not match the block");
        }
        let mut share: Vec<f32> = voice.iter().zip(music).map(|(v, m)| (v * v + 5e-11) / (v * v + m * m + 1e-10)).collect();
        let row = |side: usize, frame: usize| (side * FRAMES + frame) * BINS;
        // The seam of the block before is as good as this one's: move from one to the other.
        for (at, old) in self.seam.chunks_exact(BINS).enumerate() {
            let (side, frame) = (at / SEAM, at % SEAM);
            let new = (frame + 1) as f32 / (SEAM + 1) as f32;
            for (now, old) in share[row(side, frame)..][..BINS].iter_mut().zip(old) {
                *now = *now * new + old * (1.0 - new);
            }
        }
        let frames = FRAMES - SEAM;
        self.seam.clear();
        for side in 0..2 {
            self.seam.extend_from_slice(&share[row(side, frames)..row(side, FRAMES)]);
        }

        let mut out = [Vec::with_capacity(frames * HOP), Vec::with_capacity(frames * HOP)];
        // Four overlapping squared windows add up to 1.5.
        let scale = 1.0 / (1.5 * SIZE as f32);
        let mut re = vec![0.0; SIZE];
        let mut im = vec![0.0; SIZE];
        for (frame, moment) in self.moments.iter().enumerate().take(frames) {
            let shares = [0, 1].map(|side| &share[row(side, frame)..][..BINS]);
            let high = shares.map(|share| share[BINS - EDGE..].iter().sum::<f32>() / EDGE as f32);
            for at in 0..HALF {
                let ((lr, li), (rr, ri)) = moment.sides(at);
                let (l, r) = if at < BINS { (shares[0][at], shares[1][at]) } else { (high[0], high[1]) };
                let (lr, li, rr, ri) = (lr * l, li * l, rr * r, ri * r);
                re[at] = lr - ri;
                im[at] = li + rr;
                if at > 0 && at < SIZE / 2 {
                    re[SIZE - at] = lr + ri;
                    im[SIZE - at] = rr - li;
                }
            }
            self.fft.back(&mut re, &mut im);
            for (side, (sum, data)) in self.sum.iter_mut().zip([&re, &im]).enumerate() {
                for ((sum, value), window) in sum.iter_mut().zip(data).zip(&self.window) {
                    *sum += value * window * scale;
                }
                out[side].extend_from_slice(&sum[..HOP]);
                sum.copy_within(HOP.., 0);
                sum[SIZE - HOP..].fill(0.0);
            }
        }
        self.moments.drain(..frames);

        let skip = self.skip.min(out[0].len());
        self.skip -= skip;
        let length = ((out[0].len() - skip) as u64).min(self.taken - self.given) as usize;
        self.given += length as u64;
        let mut all = Vec::with_capacity(4 * length);
        for side in &out {
            all.extend_from_slice(&side[skip..skip + length]);
        }
        // What is not voice is music, to the last bit: both together are the song again.
        for (side, voice) in self.song.iter_mut().zip(&out) {
            all.extend(side.drain(..length).zip(&voice[skip..]).map(|(song, voice)| song - voice));
        }
        Ok(all)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noise(length: usize, mut seed: u32) -> Vec<f32> {
        (0..length)
            .map(|_| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (seed >> 8) as f32 / (1 << 23) as f32 - 1.0
            })
            .collect()
    }

    /// Runs a song through in pieces, with a made up network.
    fn through(length: usize, piece: usize, net: impl Fn(&[f32]) -> (Vec<f32>, Vec<f32>)) -> ([Vec<f32>; 2], [Vec<f32>; 4]) {
        let song = [noise(length, 1), noise(length, 2)];
        let mut out: [Vec<f32>; 4] = Default::default();
        let mut splitter = Splitter::new();
        let mut drain = |splitter: &mut Splitter| loop {
            let block = splitter.block();
            if block.is_empty() {
                break;
            }
            let (voice, music) = net(&block);
            let made = splitter.part(&voice, &music).unwrap();
            let each = made.len() / 4;
            for (at, out) in out.iter_mut().enumerate() {
                out.extend_from_slice(&made[at * each..(at + 1) * each]);
            }
        };
        for (left, right) in song[0].chunks(piece).zip(song[1].chunks(piece)) {
            splitter.push(left, right);
            drain(&mut splitter);
        }
        splitter.close();
        drain(&mut splitter);
        (song, out)
    }

    fn apart(a: &[f32], b: &[f32]) -> f32 {
        assert_eq!(a.len(), b.len());
        a.iter().zip(b).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max)
    }

    #[test]
    fn a_song_that_is_all_voice_comes_back_whole() {
        // Shorter than a window, around one block, and several blocks.
        for length in [1, 900, 44_100, (FRAMES - SEAM) * HOP - LEAD, (FRAMES - SEAM) * HOP + 1, 1_300_000] {
            let (song, out) = through(length, 44_100, |block| (block.to_vec(), vec![0.0; block.len()]));
            assert!(apart(&song[0], &out[0]) < 1e-4, "{length}");
            assert!(apart(&song[1], &out[1]) < 1e-4, "{length}");
            assert!(apart(&vec![0.0; length], &out[2]) < 1e-4, "{length}");
        }
    }

    #[test]
    fn voice_and_music_add_up_to_the_song() {
        let (song, out) = through(700_000, 3_000, |block| (block.iter().map(|v| v * 0.3).collect(), block.iter().map(|v| v * 0.7).collect()));
        for side in 0..2 {
            let both: Vec<f32> = out[side].iter().zip(&out[side + 2]).map(|(a, b)| a + b).collect();
            assert!(apart(&song[side], &both) < 1e-6);
        }
    }

    #[test]
    fn the_size_of_the_pieces_does_not_matter() {
        // A mask that changes along the block, as real ones do.
        let net = |block: &[f32]| (block.iter().enumerate().map(|(at, v)| v * (at % 97) as f32 / 97.0).collect(), block.to_vec());
        let (_, one) = through(1_000_000, 1_000_000, net);
        let (_, many) = through(1_000_000, 777, net);
        assert_eq!(one, many);
    }

    #[test]
    fn a_wrong_guess_is_refused() {
        let mut splitter = Splitter::new();
        assert!(splitter.part(&[0.0], &[0.0]).is_err());
        assert!(splitter.block().is_empty());
    }
}
