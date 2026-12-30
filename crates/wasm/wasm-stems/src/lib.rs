//! Splits a song into voice and music on the person's own device, for Holi Video.
//! `Net` runs one Spleeter network; `Splitter` does the sound around it, a few seconds at a time.
mod fft;
mod split;

use rten::{Model, NodeId, ValueOrView};
use rten_tensor::prelude::*;
use rten_tensor::{NdTensorView, Tensor};
use wasm_bindgen::prelude::*;

pub use split::{Splitter, BINS, FRAMES};

/// One network: from how loud each pitch of the song is, it guesses how much of it belongs to its part.
#[wasm_bindgen]
pub struct Net {
    model: Model,
    input: NodeId,
    output: NodeId,
}

#[wasm_bindgen]
impl Net {
    #[wasm_bindgen(constructor)]
    pub fn new(onnx: Vec<u8>) -> Result<Net, JsError> {
        Net::open(onnx).map_err(|error| JsError::new(&error))
    }

    /// `block` comes from `Splitter::block`; the answer has the same shape.
    pub fn guess(&self, block: &[f32]) -> Result<Vec<f32>, JsError> {
        self.answer(block).map_err(|error| JsError::new(&error))
    }
}

impl Net {
    pub fn open(onnx: Vec<u8>) -> Result<Net, String> {
        let model = Model::load(onnx).map_err(|error| error.to_string())?;
        let input = *model.input_ids().first().ok_or("The model has no input")?;
        let output = *model.output_ids().first().ok_or("The model has no output")?;
        Ok(Net { model, input, output })
    }

    pub fn answer(&self, block: &[f32]) -> Result<Vec<f32>, String> {
        if block.len() != 2 * FRAMES * BINS {
            return Err("The block does not match the model".into());
        }
        let view = NdTensorView::from_data([2, 1, FRAMES, BINS], block);
        let made = self
            .model
            .run(vec![(self.input, ValueOrView::from(view.as_dyn()))], &[self.output], None)
            .map_err(|error| error.to_string())?;
        let part: Tensor<f32> = made
            .into_iter()
            .next()
            .and_then(|value| value.try_into().ok())
            .ok_or("The model does not answer with floats")?;
        Ok(part.to_vec())
    }
}
