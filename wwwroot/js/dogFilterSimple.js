// wwwroot/js/dogFilterSimple.js
// Dynamic manifest loader + EXIF fix + warmup + high-quality display.
// Use window.selectFilter(manifestUrl) to switch filters at runtime.

(async () => {
  const logEl = document.getElementById("log");
  const log = msg => {
    if (logEl) logEl.textContent = typeof msg === "string" ? msg : JSON.stringify(msg);
    console.log(msg);
  };

  const fileInput = document.getElementById("imgFile");
  const applyBtn = document.getElementById("applyBtn");
  const canvas = document.getElementById("canvas");
  const ctx = canvas.getContext("2d");

  // Start disabled until ready
  if (applyBtn) applyBtn.disabled = true;

  // small helpers
  function readFileAsArrayBuffer(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = rej;
      fr.readAsArrayBuffer(file);
    });
  }
  function readFileAsDataURL(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = rej;
      fr.readAsDataURL(file);
    });
  }

  // EXIF-aware loader returns upright Image
  async function loadImageFileCorrectOrientation(file) {
    let orient = 1;
    try {
      const ab = await readFileAsArrayBuffer(file);
      if (window.EXIF && EXIF.readFromBinaryFile) {
        const info = EXIF.readFromBinaryFile(ab);
        orient = info?.Orientation || orient;
      }
    } catch (e) { console.warn("Binary EXIF read failed:", e); }

    try {
      if ((!orient || orient === 1) && window.EXIF && EXIF.getData) {
        const dataUrl = await readFileAsDataURL(file);
        await new Promise((res, rej) => {
          const tmp = new Image();
          tmp.onload = () => {
            try {
              EXIF.getData(tmp, function () {
                const o = EXIF.getTag(this, "Orientation");
                if (o) orient = o;
              });
            } catch (e) { /* ignore */ }
            res();
          };
          tmp.onerror = rej;
          tmp.src = dataUrl;
        });
      }
    } catch (e) { console.warn("EXIF fallback failed:", e); }

    const dataUrl = await readFileAsDataURL(file);
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.crossOrigin = "anonymous";
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = dataUrl;
    });

    const cw = (orient >= 5 && orient <= 8) ? img.naturalHeight : img.naturalWidth;
    const ch = (orient >= 5 && orient <= 8) ? img.naturalWidth : img.naturalHeight;

    const tmp = document.createElement("canvas");
    tmp.width = cw;
    tmp.height = ch;
    const tctx = tmp.getContext("2d");

    switch (orient) {
      case 2: tctx.translate(cw, 0); tctx.scale(-1, 1); break;
      case 3: tctx.translate(cw, ch); tctx.rotate(Math.PI); break;
      case 4: tctx.translate(0, ch); tctx.scale(1, -1); break;
      case 5: tctx.rotate(0.5 * Math.PI); tctx.scale(1, -1); break;
      case 6: tctx.translate(cw, 0); tctx.rotate(0.5 * Math.PI); break;
      case 7: tctx.translate(cw, 0); tctx.rotate(0.5 * Math.PI); tctx.scale(-1, 1); break;
      case 8: tctx.translate(0, ch); tctx.rotate(-0.5 * Math.PI); break;
      default: break;
    }

    tctx.drawImage(img, 0, 0);
    const uprightDataUrl = tmp.toDataURL("image/png");
    const uprightImg = await new Promise((res, rej) => {
      const u = new Image();
      u.crossOrigin = "anonymous";
      u.onload = () => res(u);
      u.onerror = rej;
      u.src = uprightDataUrl;
    });

    return uprightImg;
  }

  // Try to set TF backend (best-effort)
  try { await tf.setBackend?.('webgl'); await tf.ready?.(); log('TF backend ready'); } catch (e) { console.warn(e); }

  // --- dynamic manifest logic
  // If window.selectedFilterManifest is set (string), we use that; otherwise no default.
  function defaultManifestUrl() {
    return null;
  }

  // current runtime state
  let manifestUrl = (window.selectedFilterManifest && typeof window.selectedFilterManifest === 'string')
    ? window.selectedFilterManifest
    : defaultManifestUrl();
  let manifest = null;
  let sprite = null;
  let spriteBaseUrl = null; // folder containing manifest

  // helper to resolve sprite path relative to manifest URL
  function resolveSpriteUrl(manifestUrl, spritePath) {
    try {
      // manifestUrl may be absolute or relative; use URL with base location
      const base = new URL(manifestUrl, location.href);
      const baseFolder = base.pathname.substring(0, base.pathname.lastIndexOf('/') + 1);
      // build absolute path relative to host
      return new URL(spritePath, base.origin + baseFolder).href;
    } catch (e) {
      // fallback: naive join
      const idx = manifestUrl.lastIndexOf('/');
      const folder = idx >= 0 ? manifestUrl.substring(0, idx + 1) : '';
      return folder + spritePath;
    }
  }

  // function to load manifest and sprite (can be called to switch filters)
  async function loadManifestAndSprite(url) {
    manifestUrl = url || manifestUrl || defaultManifestUrl();
    log("Loading manifest: " + manifestUrl);
    try {
      const r = await fetch(manifestUrl);
      if (!r.ok) throw new Error("manifest fetch failed: " + r.status);
      manifest = await r.json();
      log("Manifest loaded: " + (manifest.name || manifestUrl));
    } catch (e) {
      log("Failed to load manifest: " + e.message);
      throw e;
    }

    // compute base folder
    spriteBaseUrl = manifestUrl.substring(0, manifestUrl.lastIndexOf('/') + 1);
    
    // Only load sprite if single-sprite mode (has assets.sprite)
    if (manifest.assets && manifest.assets.sprite) {
      const spriteUrl = resolveSpriteUrl(manifestUrl, manifest.assets.sprite);
      sprite = new Image();
      sprite.crossOrigin = "anonymous";
      sprite.src = spriteUrl;
      await new Promise((res, rej) => { sprite.onload = res; sprite.onerror = () => rej(new Error("Sprite load failed: " + spriteUrl)); });
      log("Sprite loaded: " + spriteUrl);
    } else if (manifest.layers && manifest.layers.length > 0) {
      // Multi-layer mode - sprites will be loaded individually during apply
      log("Multi-layer filter loaded (" + manifest.layers.length + " layers)");
      sprite = null; // No single sprite
    } else {
      throw new Error("Manifest has no sprite or layers");
    }
  }

  // expose function to allow UI/dropdown to change filter at runtime
  window.selectFilter = async function(newManifestUrl) {
    try {
      if (!newManifestUrl) throw new Error("manifest URL required");
      // set global for other code
      window.selectedFilterManifest = newManifestUrl;
      // clear canvas to remove old filter
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // load new manifest and sprite
      await loadManifestAndSprite(newManifestUrl);
      log("Filter switched to: " + (manifest.name || newManifestUrl));
      // re-warm detector if desired (we already warmed once below); keep button enabled
      if (applyBtn) applyBtn.disabled = false;
    } catch (e) {
      console.error("selectFilter failed:", e);
      alert("Failed to load filter: " + (e.message || e));
    }
  };

  window.getCurrentFilter = () => ({ manifestUrl, manifest, spriteBaseUrl });

  // initially load chosen or default filter (if set)
  if (manifestUrl) {
    try {
      await loadManifestAndSprite(manifestUrl);
    } catch (e) {
      // already logged inside loader
      log("Failed to load initial filter. Please select a filter from the dropdown.");
    }
  } else {
    log("No filter selected. Please choose a filter from the dropdown.");
  }

  // --- init face-landmarks (new API preferred)
  let detector = null, modelLegacy = null;
  try {
    if (typeof faceLandmarksDetection !== "undefined") {
      if (faceLandmarksDetection.createDetector && faceLandmarksDetection.SupportedModels && typeof tf.loadGraphModel === 'function') {
        const modelName = faceLandmarksDetection.SupportedModels?.MediaPipeFaceMesh || faceLandmarksDetection.SupportedModels?.mediapipeFacemesh || "MediaPipeFaceMesh";
        detector = await faceLandmarksDetection.createDetector(modelName, { runtime: "tfjs", maxFaces: 1 });
        log("Using new createDetector API");
      } else if (faceLandmarksDetection.load) {
        modelLegacy = await faceLandmarksDetection.load(faceLandmarksDetection.SupportedPackages?.mediapipeFacemesh || "mediapipeFacemesh", { maxFaces: 1 });
        log("Using legacy load(...) API");
      } else {
        throw new Error("No usable faceLandmarksDetection API found");
      }
    } else {
      throw new Error("faceLandmarksDetection not defined (check script tags)");
    }
  } catch (err) {
    console.error("Model init failed:", err);
    log("Model init error: " + err.message);
    return;
  }

  async function detectOnCanvas(inputCanvas) {
    if (detector) {
      const preds = await detector.estimateFaces(inputCanvas);
      return preds.map(p => {
        if (p?.mesh) return { scaledMesh: p.mesh, annotations: p.annotations || null, keypoints: p.keypoints || null };
        if (p?.keypoints) {
          const mesh = p.keypoints.map(k => [k.x, k.y, k.z ?? 0]);
          return { scaledMesh: mesh, annotations: p.annotations || null, keypoints: p.keypoints || null };
        }
        return { scaledMesh: [] };
      });
    } else if (modelLegacy) {
      const preds = await modelLegacy.estimateFaces({ input: inputCanvas, flipHorizontal: false });
      return preds;
    } else {
      throw new Error("No detector/model");
    }
  }

  // warmup
  try {
    const tmp = document.createElement("canvas");
    tmp.width = 64; tmp.height = 64;
    const tctx = tmp.getContext("2d");
    tctx.fillStyle = "black"; tctx.fillRect(0,0,64,64);
    await detectOnCanvas(tmp);
    log("Detector warmed up.");
  } catch (e) {
    console.warn("Warmup failed (non-fatal):", e);
  }

  if (applyBtn) applyBtn.disabled = false;

  // detection canvas (downscaled)
  const detectCanvas = document.createElement("canvas");
  const detectCtx = detectCanvas.getContext("2d");

  function prepareDetectCanvas(img, maxDetect = 640) {
    const scale = Math.min(1, maxDetect / Math.max(img.naturalWidth, img.naturalHeight));
    detectCanvas.width = Math.round(img.naturalWidth * scale);
    detectCanvas.height = Math.round(img.naturalHeight * scale);
    return scale;
  }

  function setupDisplayCanvasForImage(img) {
    const maxDisplayCSSWidth = 900;
    const cssWidth = img.naturalWidth > maxDisplayCSSWidth ? maxDisplayCSSWidth : img.naturalWidth;
    const cssHeight = Math.round(img.naturalHeight * (cssWidth / img.naturalWidth));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = cssWidth + "px";
    canvas.style.height = cssHeight + "px";
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    return { displayScale: (cssWidth / img.naturalWidth) * dpr, dpr };
  }

  function mapPointDetectToDisplay(pt, detectScale, displayScale) {
    if (!pt || typeof pt[0] !== 'number' || typeof pt[1] !== 'number') return [0,0];
    return [pt[0] * (1 / detectScale) * displayScale, pt[1] * (1 / detectScale) * displayScale];
  }

  function computeFaceWidth(landmarks) {
    let minX = Infinity, maxX = -Infinity;
    for (const p of landmarks) { if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; }
    return maxX - minX;
  }

  function getAnnotation(pred, name) {
    if (!pred) return null;
    if (pred.annotations && pred.annotations[name]) return pred.annotations[name];
    if (pred[name]) return pred[name];
    return null;
  }

  function chooseAnchor(pred, detectScale, displayScale, customManifest) {
    const lm = pred.scaledMesh;
    const noseAnn = getAnnotation(pred, "noseTip") || getAnnotation(pred, "nose");
    const leftEyeAnn = getAnnotation(pred, "leftEye");
    const rightEyeAnn = getAnnotation(pred, "rightEye");
    const lipsUpper = getAnnotation(pred, "lipsUpperOuter") || getAnnotation(pred, "lipsUpperInner");
    const lipsLower = getAnnotation(pred, "lipsLowerOuter") || getAnnotation(pred, "lipsLowerInner");
    const chinAnn = getAnnotation(pred, "chin");

    const anchorType = ((customManifest || manifest).anchor || "nose").toLowerCase();

    if (anchorType === "nose") {
      const p = noseAnn ? noseAnn[0] : (lm[1] || lm[0]);
      return mapPointDetectToDisplay(p, detectScale, displayScale);
    }
    if (anchorType === "forehead" || anchorType === "hat") {
      const left = leftEyeAnn ? leftEyeAnn[0] : (lm[33] || lm[0]);
      const right = rightEyeAnn ? rightEyeAnn[0] : (lm[263] || lm[0]);
      const mid = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
      const eyeDist = Math.hypot(right[0] - left[0], right[1] - left[1]);
      const forehead = [mid[0], mid[1] - eyeDist * 1.0];
      return mapPointDetectToDisplay(forehead, detectScale, displayScale);
    }
    if (anchorType === "ears") {
      // Anchor between the eyes at eye level for ear-mounted accessories
      const left = leftEyeAnn ? leftEyeAnn[0] : (lm[33] || lm[0]);
      const right = rightEyeAnn ? rightEyeAnn[0] : (lm[263] || lm[0]);
      const mid = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
      return mapPointDetectToDisplay(mid, detectScale, displayScale);
    }
    if (anchorType === "mouth" || anchorType === "tongue") {
      if (lipsUpper && lipsLower) {
        const up = lipsUpper[Math.floor(lipsUpper.length / 2)];
        const low = lipsLower[Math.floor(lipsLower.length / 2)];
        const mouth = [(up[0] + low[0]) / 2, (up[1] + low[1]) / 2];
        return mapPointDetectToDisplay(mouth, detectScale, displayScale);
      }
      const p = lm[13] || lm[1] || lm[0];
      return mapPointDetectToDisplay(p, detectScale, displayScale);
    }
    if (anchorType === "chin") {
      const p = chinAnn ? chinAnn[0] : (lm[152] || lm[lm.length - 1]);
      return mapPointDetectToDisplay(p, detectScale, displayScale);
    }
    if (anchorType === "lefteye" || anchorType === "righteye") {
      const which = anchorType === "lefteye" ? leftEyeAnn : rightEyeAnn;
      const p = which ? which[0] : (lm[anchorType === "lefteye" ? 33 : 263] || lm[0]);
      return mapPointDetectToDisplay(p, detectScale, displayScale);
    }
    if (anchorType === "eyesmid" || anchorType === "eyemid") {
      const left = leftEyeAnn ? leftEyeAnn[0] : (lm[33] || lm[0]);
      const right = rightEyeAnn ? rightEyeAnn[0] : (lm[263] || lm[0]);
      const mid = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
      return mapPointDetectToDisplay(mid, detectScale, displayScale);
    }
    const p = noseAnn ? noseAnn[0] : (lm[1] || lm[0]);
    return mapPointDetectToDisplay(p, detectScale, displayScale);
  }

  function computeRotation(pred, detectScale, displayScale) {
    const leftAnn = getAnnotation(pred, "leftEye");
    const rightAnn = getAnnotation(pred, "rightEye");
    if (leftAnn && rightAnn) {
      const l = mapPointDetectToDisplay(leftAnn[0], detectScale, displayScale);
      const r = mapPointDetectToDisplay(rightAnn[0], detectScale, displayScale);
      return Math.atan2(r[1] - l[1], r[0] - l[0]);
    }
    return 0;
  }

  // Main handler
  if (applyBtn) {
    applyBtn.addEventListener("click", async () => {
      try {
        const file = fileInput.files?.[0];
        if (!file) { alert("Choose a file first"); return; }

        // load upright image (EXIF-corrected)
        const img = await loadImageFileCorrectOrientation(file);

        // Reset previous canvas state
        ctx.setTransform(1, 0, 0, 1, 0, 0);

        // setup display canvas and draw image high-quality
        const { displayScale } = setupDisplayCanvasForImage(img);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // prepare detect canvas
        const detectScale = prepareDetectCanvas(img, 640);
        detectCtx.clearRect(0, 0, detectCanvas.width, detectCanvas.height);
        detectCtx.drawImage(img, 0, 0, detectCanvas.width, detectCanvas.height);

        // Reset detector internals if available
        if (detector && typeof detector.reset === 'function') {
          try { detector.reset(); } catch (e) { console.warn('detector.reset failed', e); }
        }
        if (modelLegacy && typeof modelLegacy.reset === 'function') {
          try { modelLegacy.reset(); } catch (e) { console.warn('modelLegacy.reset failed', e); }
        }

        log("Running face detection...");
        const t0 = performance.now();
        const rawPreds = await detectOnCanvas(detectCanvas);
        const t1 = performance.now();
        log(`Detection finished (${Math.round(t1 - t0)} ms)`);

        if (!rawPreds || rawPreds.length === 0) {
          alert("No face detected");
          return;
        }

        const pred = rawPreds[0];
        const lm = pred.scaledMesh;
        if (!lm || lm.length === 0) {
          alert("Landmarks unavailable");
          return;
        }

        const rotation = computeRotation(pred, detectScale, displayScale);
        const anchor = chooseAnchor(pred, detectScale, displayScale);
        const faceWidthDetect = computeFaceWidth(lm);
        const faceWidthDisplay = faceWidthDetect * (1 / detectScale) * displayScale;

        // Check if manifest has layers (multi-sprite) or single sprite
        const layers = manifest.layers || [
          {
            sprite: sprite,
            anchor: manifest.anchor || "nose",
            scaleMultiplier: manifest.scaleMultiplier ?? 1.0,
            anchorOffset: manifest.anchorOffset || { x: 0, y: 0 },
            spriteAnchorX: manifest.spriteAnchorX ?? 0.5,
            spriteAnchorY: manifest.spriteAnchorY ?? 0.6,
            opacity: manifest.opacity ?? 1.0
          }
        ];

        // Draw each layer
        for (const layer of layers) {
          // Load sprite for this layer if it's a path string
          let layerSprite = sprite;
          let layerSpriteUrl = null;
          if (typeof layer.sprite === 'string') {
            layerSpriteUrl = resolveSpriteUrl(manifestUrl, layer.sprite);
            layerSprite = new Image();
            layerSprite.crossOrigin = "anonymous";
            layerSprite.src = layerSpriteUrl;
            await new Promise((res, rej) => {
              layerSprite.onload = res;
              layerSprite.onerror = () => rej(new Error("Layer sprite load failed: " + layerSpriteUrl));
            });
          }

          // Get anchor for this layer
          const layerAnchorType = layer.anchor || "nose";
          const tempManifest = { anchor: layerAnchorType };
          const layerAnchor = chooseAnchor({ ...pred, __tempManifest: tempManifest }, detectScale, displayScale, tempManifest);

          const scaleMultiplier = layer.scaleMultiplier ?? 1.0;
          const spriteAnchorY = layer.spriteAnchorY ?? 0.6;
          const spriteAnchorX = layer.spriteAnchorX ?? 0.5;
          const anchorOffset = layer.anchorOffset || { x: 0, y: 0 };
          const opacity = layer.opacity ?? 1.0;

          let anchorX = layerAnchor[0] + (anchorOffset.x * faceWidthDisplay);
          let anchorY = layerAnchor[1] + (anchorOffset.y * faceWidthDisplay);

          const spriteW = faceWidthDisplay * scaleMultiplier;
          const spriteH = spriteW * (layerSprite.naturalHeight / layerSprite.naturalWidth);

          ctx.save();
          ctx.globalAlpha = opacity;
          ctx.translate(anchorX, anchorY);
          ctx.rotate(rotation || 0);
          const drawX = -spriteW * spriteAnchorX;
          const drawY = -spriteH * spriteAnchorY;
          console.log("Drawing layer:", { sprite: layerSpriteUrl || layerSprite.src, spriteW, spriteH, drawX, drawY, anchorX, anchorY, opacity });
          ctx.drawImage(layerSprite, drawX, drawY, spriteW, spriteH);
          ctx.restore();
        }

        log("Filter applied: " + (manifest.name || "unknown"));
      } catch (err) {
        console.error(err);
        alert("Error: " + (err.message || err));
      }
    });
  }

  // done
  log("Filter module ready. Call selectFilter(manifestUrl) to switch filters.");
})();
