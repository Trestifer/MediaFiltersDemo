// wwwroot/js/filterPlayer.js
(async () => {
  console.log("filterPlayer.js loaded");

  // DOM
  const filtersListEl = document.getElementById("filtersList");
  const fileInput = document.getElementById("imgFile");
  const applyBtn = document.getElementById("applyBtn");
  const useCamBtn = document.getElementById("useCamBtn");
  const canvas = document.getElementById("displayCanvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: false });

  // Offscreen canvas for detection (smaller to speed up model)
  const detectCanvas = document.createElement("canvas");
  const detectCtx = detectCanvas.getContext("2d");

  let model = null;
  let filters = [];
  let selectedFilterId = null;
  let selectedFilter = null;
  let spriteImg = null;

  // Input sources
  let currentImage = null; // HTMLImageElement
  let videoStream = null;
  let videoEl = null;
  let liveMode = false;
  let running = false;

  // Load available filters from server
  async function loadFilterList() {
    const res = await fetch("/api/filters");
    filters = await res.json();
    if (!Array.isArray(filters)) filters = [];

    filtersListEl.innerHTML = "";
    if (filters.length === 0) {
      filtersListEl.innerText = "No filters found in /filters";
      return;
    }

    filters.forEach(f => {
      const btn = document.createElement("button");
      btn.textContent = f.id;
      btn.style.display = "block";
      btn.style.marginBottom = "6px";
      btn.onclick = () => selectFilter(f.id);
      filtersListEl.appendChild(btn);
    });

    // auto-select first
    selectFilter(filters[0].id);
  }

  function selectFilter(id) {
    selectedFilterId = id;
    selectedFilter = null;
    spriteImg = null;
    // highlight selection visually
    Array.from(filtersListEl.children).forEach(btn => {
      btn.style.fontWeight = btn.textContent === id ? "700" : "400";
    });
  }

  // Load manifest and sprite for the selected filter
  async function ensureSelectedFilterLoaded() {
    if (!selectedFilterId) throw new Error("No filter selected");
    if (selectedFilter && spriteImg) return selectedFilter;

    // fetch manifest
    const manifestUrl = `/filters/${selectedFilterId}/manifest.json`;
    const r = await fetch(manifestUrl);
    if (!r.ok) throw new Error("Failed to load manifest: " + manifestUrl);
    selectedFilter = await r.json();

    // load sprite if present
    const spritePath = selectedFilter?.assets?.sprite;
    if (spritePath) {
      spriteImg = new Image();
      spriteImg.src = `/filters/${selectedFilterId}/${spritePath}`;
      await new Promise((res, rej) => {
        spriteImg.onload = res;
        spriteImg.onerror = () => rej(new Error("Failed to load sprite"));
      });
    }
    return selectedFilter;
  }

  // Initialize TF.js face-landmarks-detection model
  async function initModel() {
    if (model) return model;
    await tf.setBackend("webgl");
    model = await faceLandmarksDetection.load(
      faceLandmarksDetection.SupportedPackages.mediapipeFacemesh,
      { maxFaces: 1 } // only need one face for this demo
    );
    console.log("face-landmarks-detection model loaded");
    return model;
  }

  // Resize canvas for display while preserving aspect ratio
  function fitDisplayCanvas(w, h) {
    const maxWidth = 900;
    const scale = w > maxWidth ? maxWidth / w : 1;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    return scale;
  }

  // Downscale image to a reasonable detect size
  function prepareDetectCanvas(sourceW, sourceH, maxDetectSize = 512) {
    const scale = Math.min(1, maxDetectSize / Math.max(sourceW, sourceH));
    detectCanvas.width = Math.round(sourceW * scale);
    detectCanvas.height = Math.round(sourceH * scale);
    return scale;
  }

  // Map normalized landmark positions to display canvas coordinates
  function lmToDisplay(pt, sourceW, sourceH, displayScale) {
    // face-landmarks-detection returns scaledMesh points in pixels when given a canvas/video/image,
    // but when we feed the downscaled detectCanvas we must rescale back.
    // Here we assume input to model was detectCanvas, so pt is [x,y,z] in detectCanvas coords.
    return [pt[0] * (1 / detectScale) * displayScale, pt[1] * (1 / detectScale) * displayScale];
  }

  // Utility: compute face width from landmarks (min/max x)
  function computeFaceWidth(landmarks) {
    let minX = Infinity, maxX = -Infinity;
    for (const p of landmarks) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
    }
    return maxX - minX;
  }

  // Core: detect and draw for a given source (image or video frame)
  let detectScale = 1; // current detect downscale factor
  async function detectAndDraw() {
    if (!selectedFilter) return;
    if (!model) await initModel();

    // choose source: image or video
    let srcW, srcH;
    if (liveMode && videoEl) {
      srcW = videoEl.videoWidth;
      srcH = videoEl.videoHeight;
    } else if (currentImage) {
      srcW = currentImage.naturalWidth;
      srcH = currentImage.naturalHeight;
    } else {
      return;
    }

    // prepare canvases
    const displayScale = fitDisplayCanvas(srcW, srcH);
    // prepare detect canvas (downscaled)
    detectScale = prepareDetectCanvas(srcW, srcH, 480); // tuned for speed/accuracy

    // draw source into detectCanvas once per frame (video) or once for image
    if (liveMode && videoEl) {
      detectCtx.drawImage(videoEl, 0, 0, detectCanvas.width, detectCanvas.height);
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    } else {
      detectCtx.drawImage(currentImage, 0, 0, detectCanvas.width, detectCanvas.height);
      ctx.drawImage(currentImage, 0, 0, canvas.width, canvas.height);
    }

    // run detection on detectCanvas
    const predictions = await model.estimateFaces({input: detectCanvas, flipHorizontal: false});
    if (!predictions || predictions.length === 0) {
      // nothing detected — leave original image
      return;
    }

    const p = predictions[0];
    const lm = p.scaledMesh || p.annotations; // handle shapes
    // ensure landmarks in pixel coords on detectCanvas: p.scaledMesh is already in detectCanvas coords

    // compute face width in detectCanvas coords and scale to display
    const faceWidthDetect = computeFaceWidth(lm);
    const faceWidthDisplay = faceWidthDetect * (1 / detectScale) * displayScale;

    // choose anchor landmark (manifest supports named or explicit indices)
    const anchors = selectedFilter.anchorLandmarks || {};
    // fallback: use nose tip index 1
    const noseIdx = anchors.noseTip ?? 1;
    const leftEyeIdx = anchors.leftEye ?? 33;
    const rightEyeIdx = anchors.rightEye ?? 263;

    // get points in detectCanvas coords then map to display coords
    const nosePtDetect = lm[noseIdx];
    const leftEyePtDetect = lm[leftEyeIdx];
    const rightEyePtDetect = lm[rightEyeIdx];

    // convert to display coords
    const nose = [ nosePtDetect[0] * (1 / detectScale) * displayScale, nosePtDetect[1] * (1 / detectScale) * displayScale ];
    const leftEye = [ leftEyePtDetect[0] * (1 / detectScale) * displayScale, leftEyePtDetect[1] * (1 / detectScale) * displayScale ];
    const rightEye = [ rightEyePtDetect[0] * (1 / detectScale) * displayScale, rightEyePtDetect[1] * (1 / detectScale) * displayScale ];

    // anchor base point (using manifest anchor)
    // we support "nose" anchor primarily (you can extend with other anchors)
    let anchorX = nose[0], anchorY = nose[1];

    // apply manifest anchorOffset (normalized in units of faceWidthDisplay)
    const offset = selectedFilter.anchorOffset || { x: 0, y: 0 };
    anchorX += offset.x * faceWidthDisplay;
    anchorY += offset.y * faceWidthDisplay;

    // scale from manifest
    const scaleMultiplier = selectedFilter.scaleMultiplier ?? 1.0;
    const spriteW = faceWidthDisplay * (selectedFilter.scaleMultiplier ?? 1.0);
    const spriteH = spriteImg ? (spriteW * (spriteImg.naturalHeight / spriteImg.naturalWidth)) : 0;

    // rotation: compute angle between eyes
    const angle = Math.atan2(rightEye[1] - leftEye[1], rightEye[0] - leftEye[0]);

    // draw sprite with rotation/scale centered at anchor
    if (spriteImg) {
      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.rotate(angle);
      // the sprite image's anchor point can be adjusted by manifest if needed (default center)
      const anchorPxX = spriteImg.naturalWidth * 0.5;
      const anchorPxY = spriteImg.naturalHeight * 0.5;
      // we draw centered offset so that the anchor point in PNG aligns with anchor
      ctx.drawImage(spriteImg, -spriteW * 0.5, -spriteH * (selectedFilter.anchorOffset?.y ? 1 : 0.9), spriteW, spriteH);
      ctx.restore();
    }

    // done
  }

  // UI handlers
  applyBtn.onclick = async () => {
    try {
      if (!selectedFilterId) return alert("Select a filter first");
      await ensureSelectedFilterLoaded();
      await initModel();
      // if user uploaded an image, use it
      const file = fileInput.files?.[0];
      if (file) {
        liveMode = false;
        if (videoStream) {
          stopVideo();
        }
        const img = new Image();
        img.src = URL.createObjectURL(file);
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
        });
        currentImage = img;
        await detectAndDraw();
      } else {
        // no file chosen — if camera is active, just toggle live mode
        if (!videoStream) {
          alert("Choose an image or click 'Use Camera (live)' first");
          return;
        }
        // run one frame draw (already handled by camera loop)
      }
    } catch (err) {
      console.error(err);
      alert("Error: " + err.message);
    }
  };

  useCamBtn.onclick = async () => {
    // toggle camera
    if (videoStream) {
      stopVideo();
      useCamBtn.textContent = "Use Camera (live)";
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      videoStream = s;
      videoEl = document.createElement("video");
      videoEl.autoplay = true;
      videoEl.playsInline = true;
      videoEl.muted = true;
      videoEl.srcObject = s;
      await videoEl.play();
      liveMode = true;
      useCamBtn.textContent = "Stop Camera";
      // run loop
      await initModel();
      running = true;
      cameraLoop();
    } catch (err) {
      console.error("Camera error:", err);
      alert("Cannot open camera: " + (err.message || err));
    }
  };

  function stopVideo() {
    running = false;
    if (videoStream) {
      videoStream.getTracks().forEach(t => t.stop());
      videoStream = null;
      videoEl = null;
    }
  }

  async function cameraLoop() {
    if (!running || !videoEl) return;
    try {
      await ensureSelectedFilterLoaded();
      // draw camera frame then overlay
      // draw video frame scaled into canvas
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      // run detection+draw on each animation frame (but detection runs on downscaled canvas)
      await detectAndDraw();
    } catch (err) {
      console.warn("cameraLoop error", err);
    }
    requestAnimationFrame(cameraLoop);
  }

  // initial load
  await loadFilterList();
  await initModel();

  // cleanup when page unloads
  window.addEventListener("beforeunload", () => {
    stopVideo();
  });

})();
