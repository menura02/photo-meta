from math import ceil, floor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from app.core.errors import ImageError
from app.sanitization.jpeg import ORIENTATIONS
from app.sanitization.still import orientation_of
from app.validation.jpeg import open_jpeg


def cascade_regions(gray, filename, minimum):
    model = (Path(cv2.data.haarcascades) / filename).read_text(encoding="utf-8")
    storage = cv2.FileStorage(model, cv2.FILE_STORAGE_READ | cv2.FILE_STORAGE_MEMORY)
    classifier = cv2.CascadeClassifier()
    try:
        classifier.read(storage.getFirstTopLevelNode())
    finally:
        storage.release()
    if classifier.empty():
        raise ImageError(503, "suggestions_unavailable", "Yerel tespit modeli bulunamadı.")
    return classifier.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=minimum)


def text_regions(gray):
    # Local contrast isolates both light and dark lettering. Horizontal closing joins nearby strokes.
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (13, 9))
    bright = cv2.morphologyEx(gray, cv2.MORPH_TOPHAT, kernel)
    dark = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, kernel)
    _, strokes = cv2.threshold(cv2.max(bright, dark), 38, 255, cv2.THRESH_BINARY)
    joined = cv2.morphologyEx(strokes, cv2.MORPH_CLOSE, np.ones((3, 17), dtype=np.uint8))
    contours, _ = cv2.findContours(joined, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    boxes = []
    for contour in contours:
        x, y, width, height = cv2.boundingRect(contour)
        if not (26 <= width and 7 <= height <= 100 and 2 <= width / height <= 26):
            continue
        patch = strokes[y:y + height, x:x + width]
        density = cv2.countNonZero(patch) / patch.size
        if .09 <= density <= .96:
            boxes.append((x, y, width, height))
    return boxes


def suggest(path: Path, pixels: int):
    cv2.setNumThreads(1)
    with open_jpeg(path, pixels) as image:
        orientation = orientation_of(image)
        width, height = image.size if orientation < 5 else image.size[::-1]
        image.thumbnail((1280, 1280))
        transform = ORIENTATIONS.get(orientation)
        if transform is None:
            gray = np.asarray(image.convert("L"))
        else:
            with image.transpose(transform) as upright:
                gray = np.asarray(upright.convert("L"))
    scaled_h, scaled_w = gray.shape
    equalized = cv2.equalizeHist(gray)
    detections = {
        "face": cascade_regions(equalized, "haarcascade_frontalface_default.xml", (28, 28)),
        "plate": cascade_regions(gray, "haarcascade_russian_plate_number.xml", (32, 10)),
        "text": text_regions(gray),
    }
    candidates = []
    for kind, boxes in detections.items():
        for x, y, w, h in sorted(boxes, key=lambda box: -int(box[2]) * int(box[3]))[:8]:
            pad_x, pad_y = max(2, int(w * .08)), max(2, int(h * .12))
            left = max(0, floor((x - pad_x) * width / scaled_w))
            top = max(0, floor((y - pad_y) * height / scaled_h))
            right = min(width, ceil((x + w + pad_x) * width / scaled_w))
            bottom = min(height, ceil((y + h + pad_y) * height / scaled_h))
            candidates.append({"kind": kind, "box": [left, top, right - left, bottom - top]})
    return {"width": width, "height": height, "candidates": candidates}
