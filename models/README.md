# Pretrained AI Models Directory

This folder stores the official pretrained MediaPipe `.task` / `.tflite` models used by EMPATHIX:

1. `hand_landmarker.task` — Google MediaPipe Hand Landmarker (21 3D hand landmarks for gesture recognition)
   - Source: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`
2. `efficientdet_lite0.tflite` — Google MediaPipe EfficientDet-Lite0 (COCO 80 everyday objects detection)
   - Source: `https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite`

EMPATHIX automatically downloads these models on first use (when an internet connection is available), or you can place them here manually for offline use.
