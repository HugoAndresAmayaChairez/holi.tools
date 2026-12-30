//! Runs a small ONNX model on the person's own device: background removal and face finding for Holi Image.
use rten::{Model, NodeId, ValueOrView};
use rten_tensor::prelude::*;
use rten_tensor::{NdTensorView, Tensor};
use wasm_bindgen::prelude::*;

/// A model that takes one picture, as planes of floats, and answers with planes of floats.
#[wasm_bindgen]
pub struct Vision {
    model: Model,
    outputs: Vec<NodeId>,
}

#[wasm_bindgen]
impl Vision {
    #[wasm_bindgen(constructor)]
    pub fn new(onnx: Vec<u8>) -> Result<Vision, JsError> {
        Vision::open(onnx).map_err(|error| JsError::new(&error))
    }

    /// `pixels` holds three planes of `height` by `width`. The outputs come one after another, in the model's order.
    pub fn run(&self, pixels: &[f32], width: usize, height: usize) -> Result<Vec<f32>, JsError> {
        self.answer(pixels, width, height).map_err(|error| JsError::new(&error))
    }
}

impl Vision {
    fn open(onnx: Vec<u8>) -> Result<Vision, String> {
        let model = Model::load(onnx).map_err(|error| error.to_string())?;
        let outputs = model.output_ids().to_vec();
        Ok(Vision { model, outputs })
    }

    fn answer(&self, pixels: &[f32], width: usize, height: usize) -> Result<Vec<f32>, String> {
        if width == 0 || height == 0 || pixels.len() != width * height * 3 {
            return Err("The pixels do not match the size".into());
        }
        let input = self.model.input_ids().first().copied().ok_or("The model takes no picture")?;
        let view = NdTensorView::from_data([1, 3, height, width], pixels);
        let made = self
            .model
            .run(vec![(input, ValueOrView::from(view.as_dyn()))], &self.outputs, None)
            .map_err(|error| error.to_string())?;
        let mut all = Vec::new();
        for value in made {
            let plane: Tensor<f32> = value.try_into().map_err(|_| "The model does not answer with floats")?;
            all.extend(plane.iter().copied());
        }
        Ok(all)
    }
}

#[cfg(test)]
mod tests {
    use super::Vision;

    #[test]
    fn runs_the_face_model_and_rejects_a_wrong_size() {
        let onnx = include_bytes!("../../../../web/apps/suite/public/models/faces-1.onnx").to_vec();
        let vision = Vision::open(onnx).unwrap();
        // Class, object, box and points for strides 8, 16 and 32: 8400 cells of 16 numbers.
        let made = vision.answer(&vec![0.0; 640 * 640 * 3], 640, 640).unwrap();
        assert_eq!(made.len(), 8400 * 16);
        assert!(vision.answer(&[0.0; 12], 640, 640).is_err());
        assert!(Vision::open(vec![1, 2, 3]).is_err());
    }
}
