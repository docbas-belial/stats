import {
  TELESTRATOR_VIEWBOX_H,
  TELESTRATOR_VIEWBOX_W,
} from './video-telestrator.js';

export const YOLO_INPUT_SIZE = 640;
export const COCO_PERSON_CLASS_ID = 0;
export const AI_MODEL_CACHE_NAME = 'your-stats-ai-models-v1';
export const DEFAULT_YOLO_MODEL_URL =
  'https://cdn.jsdelivr.net/gh/Hyuto/yolov8-onnxruntime-web@master/public/model/yolov8n.onnx';
export const ORT_WASM_CDN_PATH =
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';

let cachedDetector = null;
let pendingDetectorPromise = null;
let letterboxCanvas = null;
let letterboxCtx = null;

/**
 * Checks whether the current browser environment exposes WebGPU.
 * @returns {boolean}
 */
export function isWebGpuAvailable() {
  return typeof navigator !== 'undefined' && Boolean(navigator.gpu);
}

/**
 * Computes letterbox scaling and padding to fit a source frame into a square YOLO input.
 * @param {number} srcW
 * @param {number} srcH
 * @param {number} [targetSize=640]
 * @returns {{ srcW: number, srcH: number, targetSize: number, scale: number, resizedW: number, resizedH: number, padX: number, padY: number }}
 */
export function computeLetterboxTransform(
  srcW,
  srcH,
  targetSize = YOLO_INPUT_SIZE
) {
  const safeW = Math.max(1, Number(srcW) || 1);
  const safeH = Math.max(1, Number(srcH) || 1);
  const scale = Math.min(targetSize / safeW, targetSize / safeH);
  const resizedW = Math.round(safeW * scale);
  const resizedH = Math.round(safeH * scale);
  const padX = (targetSize - resizedW) / 2;
  const padY = (targetSize - resizedH) / 2;
  return {
    srcW: safeW,
    srcH: safeH,
    targetSize,
    scale,
    resizedW,
    resizedH,
    padX,
    padY,
  };
}

/**
 * Converts RGBA ImageData pixels into an NCHW Float32Array normalized to [0, 1].
 * @param {Uint8ClampedArray|Uint8Array} rgbaData
 * @param {number} [width=640]
 * @param {number} [height=640]
 * @returns {Float32Array}
 */
export function imageDataToYoloTensor(
  rgbaData,
  width = YOLO_INPUT_SIZE,
  height = YOLO_INPUT_SIZE
) {
  const pixelCount = width * height;
  const tensor = new Float32Array(3 * pixelCount);
  const inv255 = 1 / 255;

  for (let i = 0; i < pixelCount; i += 1) {
    const rgbaIdx = i * 4;
    tensor[i] = rgbaData[rgbaIdx] * inv255;
    tensor[pixelCount + i] = rgbaData[rgbaIdx + 1] * inv255;
    tensor[pixelCount * 2 + i] = rgbaData[rgbaIdx + 2] * inv255;
  }

  return tensor;
}

/**
 * Computes Intersection over Union (IoU) between two axis-aligned boxes.
 * @param {{ x1: number, y1: number, x2: number, y2: number }} a
 * @param {{ x1: number, y1: number, x2: number, y2: number }} b
 * @returns {number}
 */
export function computeIoU(a, b) {
  const interX1 = Math.max(a.x1, b.x1);
  const interY1 = Math.max(a.y1, b.y1);
  const interX2 = Math.min(a.x2, b.x2);
  const interY2 = Math.min(a.y2, b.y2);

  const interW = Math.max(0, interX2 - interX1);
  const interH = Math.max(0, interY2 - interY1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;

  const areaA = Math.max(0, a.x2 - a.x1) * Math.max(0, a.y2 - a.y1);
  const areaB = Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
  const union = areaA + areaB - interArea;
  return union > 0 ? interArea / union : 0;
}

/**
 * Applies greedy Non-Maximum Suppression sorted by confidence score descending.
 * @template T
 * @param {Array<T & { x1: number, y1: number, x2: number, y2: number, score: number }>} boxes
 * @param {number} [iouThreshold=0.45]
 * @returns {Array<T>}
 */
export function nonMaxSuppression(boxes, iouThreshold = 0.45) {
  if (!Array.isArray(boxes) || boxes.length === 0) return [];
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept = [];

  for (const candidate of sorted) {
    let suppressed = false;
    for (const selected of kept) {
      if (computeIoU(candidate, selected) > iouThreshold) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) kept.push(candidate);
  }

  return kept;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function mapLetterboxBoxToDetection(
  bx1,
  by1,
  bx2,
  by2,
  score,
  transform,
  viewW,
  viewH
) {
  const { srcW, srcH, scale, padX, padY } = transform;
  const srcX1 = clamp((bx1 - padX) / scale, 0, srcW);
  const srcY1 = clamp((by1 - padY) / scale, 0, srcH);
  const srcX2 = clamp((bx2 - padX) / scale, 0, srcW);
  const srcY2 = clamp((by2 - padY) / scale, 0, srcH);

  if (srcX2 <= srcX1 || srcY2 <= srcY1) return null;

  const nx1 = srcX1 / srcW;
  const ny1 = srcY1 / srcH;
  const nx2 = srcX2 / srcW;
  const ny2 = srcY2 / srcH;

  const x1 = nx1 * viewW;
  const y1 = ny1 * viewH;
  const x2 = nx2 * viewW;
  const y2 = ny2 * viewH;

  return {
    x1,
    y1,
    x2,
    y2,
    w: x2 - x1,
    h: y2 - y1,
    cx: (x1 + x2) / 2,
    cy: (y1 + y2) / 2,
    footX: clamp((x1 + x2) / 2, 0, viewW),
    footY: clamp(y2, 0, viewH),
    normBox: { x1: nx1, y1: ny1, x2: nx2, y2: ny2 },
    score,
    classId: COCO_PERSON_CLASS_ID,
  };
}

/**
 * Decodes YOLOv8/YOLO11 ONNX person detections into telestrator coordinates and foot positions.
 * Supports both `[1, 84, N]` (channels-first) and `[1, N, 84]` / `[1, N, 6]` output layouts.
 * @param {Float32Array|Array<number>} outputData
 * @param {Array<number>} outputDims
 * @param {ReturnType<typeof computeLetterboxTransform>} transform
 * @param {{ confThreshold?: number, iouThreshold?: number, viewW?: number, viewH?: number, maxDetections?: number }} [options]
 * @returns {Array<object>}
 */
export function decodeYoloPersonDetections(
  outputData,
  outputDims,
  transform,
  options = {}
) {
  const {
    confThreshold = 0.35,
    iouThreshold = 0.45,
    viewW = TELESTRATOR_VIEWBOX_W,
    viewH = TELESTRATOR_VIEWBOX_H,
    maxDetections = 40,
  } = options;

  if (!outputData || !Array.isArray(outputDims) || outputDims.length < 3) {
    return [];
  }

  const dim1 = outputDims[1];
  const dim2 = outputDims[2];
  const rawCandidates = [];

  // End-to-end NMS-free layout: [1, N, 6] => [x1, y1, x2, y2, score, classId]
  if (dim2 === 6) {
    for (let i = 0; i < dim1; i += 1) {
      const offset = i * 6;
      const score = outputData[offset + 4];
      const classId = Math.round(outputData[offset + 5]);
      if (classId !== COCO_PERSON_CLASS_ID || score < confThreshold) continue;
      const det = mapLetterboxBoxToDetection(
        outputData[offset],
        outputData[offset + 1],
        outputData[offset + 2],
        outputData[offset + 3],
        score,
        transform,
        viewW,
        viewH
      );
      if (det) rawCandidates.push(det);
    }
    return rawCandidates
      .sort((a, b) => b.score - a.score)
      .slice(0, maxDetections);
  }

  const isChannelsFirst =
    dim1 === 84 && dim2 !== 84
      ? true
      : dim2 === 84 && dim1 !== 84
        ? false
        : dim1 < dim2; // e.g., [1, 84, 8400]
  const numAnchors = isChannelsFirst ? dim2 : dim1;
  const numAttrs = isChannelsFirst ? dim1 : dim2;
  if (numAttrs < 5) return [];

  const personScoreAttr = 4 + COCO_PERSON_CLASS_ID;
  for (let i = 0; i < numAnchors; i += 1) {
    const score = isChannelsFirst
      ? outputData[personScoreAttr * numAnchors + i]
      : outputData[i * numAttrs + personScoreAttr];

    if (score < confThreshold) continue;

    const cx = isChannelsFirst
      ? outputData[0 * numAnchors + i]
      : outputData[i * numAttrs];
    const cy = isChannelsFirst
      ? outputData[1 * numAnchors + i]
      : outputData[i * numAttrs + 1];
    const w = isChannelsFirst
      ? outputData[2 * numAnchors + i]
      : outputData[i * numAttrs + 2];
    const h = isChannelsFirst
      ? outputData[3 * numAnchors + i]
      : outputData[i * numAttrs + 3];

    const det = mapLetterboxBoxToDetection(
      cx - w / 2,
      cy - h / 2,
      cx + w / 2,
      cy + h / 2,
      score,
      transform,
      viewW,
      viewH
    );
    if (det) rawCandidates.push(det);
  }

  return nonMaxSuppression(rawCandidates, iouThreshold).slice(0, maxDetections);
}

/**
 * Fetches an ONNX model binary with Cache API persistence and streaming progress callbacks.
 * @param {string} [modelUrl]
 * @param {{ onProgress?: (progress: { loaded: number, total: number, ratio: number|null, fromCache: boolean }) => void, signal?: AbortSignal }} [options]
 * @returns {Promise<ArrayBuffer>}
 */
export async function fetchModelBufferWithCache(
  modelUrl = DEFAULT_YOLO_MODEL_URL,
  options = {}
) {
  const { onProgress, signal } = options;
  const hasCache = typeof caches !== 'undefined';

  if (hasCache) {
    try {
      const cache = await caches.open(AI_MODEL_CACHE_NAME);
      const cachedRes = await cache.match(modelUrl);
      if (cachedRes && cachedRes.ok) {
        const buffer = await cachedRes.arrayBuffer();
        onProgress?.({
          loaded: buffer.byteLength,
          total: buffer.byteLength,
          ratio: 1,
          fromCache: true,
        });
        return buffer;
      }
    } catch {
      // Cache lookup failed (e.g., restricted storage); fall back to network fetch.
    }
  }

  const response = await fetch(modelUrl, { signal });
  if (!response.ok) {
    throw new Error(
      `Failed to download AI detection model (${response.status} ${response.statusText})`
    );
  }

  const total = Number(response.headers.get('content-length')) || 0;
  let buffer;

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onProgress?.({
        loaded,
        total,
        ratio: total > 0 ? Math.min(1, loaded / total) : null,
        fromCache: false,
      });
    }

    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = merged.buffer;
  } else {
    buffer = await response.arrayBuffer();
    onProgress?.({
      loaded: buffer.byteLength,
      total: buffer.byteLength,
      ratio: 1,
      fromCache: false,
    });
  }

  if (hasCache) {
    try {
      const cache = await caches.open(AI_MODEL_CACHE_NAME);
      await cache.put(
        modelUrl,
        new Response(buffer.slice(0), {
          headers: { 'Content-Type': 'application/octet-stream' },
        })
      );
    } catch {
      // Ignore quota/storage errors when caching the model.
    }
  }

  return buffer;
}

/**
 * Lazy-loads the ONNX Runtime Web YOLO person detector with WebGPU + WASM fallback.
 * @param {{ modelUrl?: string, wasmPaths?: string, onProgress?: Function, signal?: AbortSignal }} [options]
 * @returns {Promise<{ session: object, provider: string, ort: object, inputName: string, outputName: string }>}
 */
export async function loadPersonDetector(options = {}) {
  if (cachedDetector) return cachedDetector;
  if (pendingDetectorPromise) return pendingDetectorPromise;

  const {
    modelUrl = DEFAULT_YOLO_MODEL_URL,
    wasmPaths = ORT_WASM_CDN_PATH,
    onProgress,
    signal,
  } = options;

  pendingDetectorPromise = (async () => {
    const ort = await import('onnxruntime-web');
    if (ort?.env?.wasm) {
      if (wasmPaths) ort.env.wasm.wasmPaths = wasmPaths;
      // Avoid cross-origin Worker / SharedArrayBuffer errors when COOP/COEP headers are absent.
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
    }

    const modelBuffer = await fetchModelBufferWithCache(modelUrl, {
      onProgress,
      signal,
    });
    const modelBytes = new Uint8Array(modelBuffer);

    // Prefer deterministic WASM SIMD across all browsers/GPUs; WebGPU can emit NaNs on some YOLO ops.
    const providersToTry = [['wasm']];

    let session = null;
    let activeProvider = 'wasm';
    let lastError = null;

    for (const executionProviders of providersToTry) {
      try {
        session = await ort.InferenceSession.create(modelBytes, {
          executionProviders,
          graphOptimizationLevel: 'all',
        });
        activeProvider = executionProviders[0];
        break;
      } catch (err) {
        lastError = err;
      }
    }

    if (!session) {
      throw lastError || new Error('Unable to initialize AI detection session.');
    }

    cachedDetector = {
      session,
      provider: activeProvider,
      ort,
      inputName: session.inputNames?.[0] || 'images',
      outputName: session.outputNames?.[0] || 'output0',
    };
    return cachedDetector;
  })();

  try {
    return await pendingDetectorPromise;
  } finally {
    pendingDetectorPromise = null;
  }
}

/**
 * Releases the cached ONNX Runtime session if loaded.
 * @returns {Promise<void>}
 */
export async function disposePersonDetector() {
  const detector = cachedDetector;
  cachedDetector = null;
  if (detector?.session && typeof detector.session.release === 'function') {
    try {
      await detector.session.release();
    } catch {
      // Ignore release errors.
    }
  }
}

function getLetterboxCanvas(size = YOLO_INPUT_SIZE) {
  if (typeof document === 'undefined') {
    throw new Error('Letterbox frame extraction requires a browser DOM.');
  }
  if (!letterboxCanvas) {
    letterboxCanvas = document.createElement('canvas');
    letterboxCtx = letterboxCanvas.getContext('2d', {
      willReadFrequently: true,
    });
  }
  if (letterboxCanvas.width !== size || letterboxCanvas.height !== size) {
    letterboxCanvas.width = size;
    letterboxCanvas.height = size;
  }
  return { canvas: letterboxCanvas, ctx: letterboxCtx };
}

/**
 * Detects all people in a video or canvas frame and returns bounding boxes + foot coordinates.
 * @param {HTMLVideoElement|HTMLCanvasElement} source
 * @param {{ detector?: object, confThreshold?: number, iouThreshold?: number, modelUrl?: string, onProgress?: Function, signal?: AbortSignal }} [options]
 * @returns {Promise<{ detections: Array<object>, provider: string }>}
 */
export async function detectPeopleInFrame(source, options = {}) {
  const {
    detector: providedDetector,
    confThreshold = 0.25,
    iouThreshold = 0.45,
    modelUrl,
    onProgress,
    signal,
  } = options;

  const srcW = source?.videoWidth || source?.width || 0;
  const srcH = source?.videoHeight || source?.height || 0;
  if (srcW <= 0 || srcH <= 0) {
    return { detections: [], provider: 'none' };
  }

  const detector =
    providedDetector ||
    (await loadPersonDetector({ modelUrl, onProgress, signal }));
  const transform = computeLetterboxTransform(srcW, srcH, YOLO_INPUT_SIZE);
  const { ctx } = getLetterboxCanvas(YOLO_INPUT_SIZE);

  ctx.fillStyle = '#727272';
  ctx.fillRect(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE);
  ctx.drawImage(
    source,
    0,
    0,
    srcW,
    srcH,
    transform.padX,
    transform.padY,
    transform.resizedW,
    transform.resizedH
  );

  const imageData = ctx.getImageData(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE);
  const tensorData = imageDataToYoloTensor(
    imageData.data,
    YOLO_INPUT_SIZE,
    YOLO_INPUT_SIZE
  );

  const inputTensor = new detector.ort.Tensor('float32', tensorData, [
    1,
    3,
    YOLO_INPUT_SIZE,
    YOLO_INPUT_SIZE,
  ]);
  const outputs = await detector.session.run({
    [detector.inputName]: inputTensor,
  });
  const outputTensor =
    outputs[detector.outputName] || Object.values(outputs)[0];
  const outputData =
    typeof outputTensor?.getData === 'function'
      ? await outputTensor.getData()
      : outputTensor?.data;

  const detections = decodeYoloPersonDetections(
    outputData,
    outputTensor?.dims,
    transform,
    { confThreshold, iouThreshold }
  );

  return { detections, provider: detector.provider };
}
