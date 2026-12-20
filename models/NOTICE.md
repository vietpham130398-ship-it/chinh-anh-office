# Model AI dùng trong app (chạy hoàn toàn trên máy người dùng)

- `selfie_multiclass_256x256.tflite`, `interactive_segmentation.task`: Google MediaPipe, Apache License 2.0.
- `lama512.part0/1` (ghép lại thành 1 file ONNX): LaMa big-lama (Samsung AI, https://github.com/advimman/lama, Apache 2.0), chuyển sang ONNX với FFT thay bằng phép nhân ma trận, trọng số lưu float16.
- `migan_512.onnx`: MI-GAN (Picsart AI Research, https://github.com/Picsart-AI-Research/MI-GAN), MIT License.
  Chuyển sang ONNX từ bản `migan_traced.pt` của IOPaint (Apache 2.0).
- `mobilesam_encoder.onnx` + `sam_decoder.onnx`: MobileSAM (https://github.com/ChaoningZhang/MobileSAM, Apache 2.0) với bộ giải mã Segment Anything (Meta, Apache 2.0); bản ONNX tải từ trang phát hành của X-AnyLabeling.
