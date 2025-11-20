// wwwroot/js/dogFilter.js

console.log("Dog filter page loaded (dogFilter.js)");

// --- DOM elements ---
const fileInput = document.getElementById("imgFile");
const applyBtn = document.getElementById("applyBtn");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

// dog ears PNG in wwwroot/images
const dogEars = new Image();
// change this if your file name is different
dogEars.src = "/images/pngegg.png";

let faceMesh = null;
let currentImage = null;

// timing
let sendStartTime = 0;

// --- helper: load external scripts dynamically ---
function loadScript(src) {
    return new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src;
        s.crossOrigin = "anonymous";
        s.onload = () => resolve();
        s.onerror = (e) => reject(e);
        document.head.appendChild(s);
    });
}

// --- resize image before sending to FaceMesh (for speed) ---
function resizeImageForFaceMesh(img) {
    // FaceMesh works fine at ~256–512px width
    const maxW = 512;
    const scale = img.width > maxW ? maxW / img.width : 1;

    const off = document.createElement("canvas");
    off.width = img.width * scale;
    off.height = img.height * scale;

    const octx = off.getContext("2d");
    octx.drawImage(img, 0, 0, off.width, off.height);

    console.log(
        `Resized for FaceMesh: original=${img.width}x${img.height}, ` +
        `resized=${off.width}x${off.height}`
    );

    return off;
}

// --- init MediaPipe FaceMesh ---
async function initFaceMesh() {
    try {
        console.log("Loading MediaPipe FaceMesh scripts...");

        await loadScript("https://cdn.jsdelivr.net/npm/@mediapipe/drawing_utils/drawing_utils.js");
        await loadScript("https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/face_mesh.js");

        if (typeof FaceMesh === "undefined") {
            console.error("Global FaceMesh constructor not found after loading scripts.");
            return;
        }

        console.log("Initializing FaceMesh...");

        faceMesh = new FaceMesh({
            locateFile: (file) =>
                `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
        });

        faceMesh.setOptions({
            maxNumFaces: 1,
            refineLandmarks: true,
            minDetectionConfidence: 0.3,
            minTrackingConfidence: 0.3
        });

        faceMesh.onResults(onFaceResults);

        console.log("FaceMesh initialized");
    } catch (err) {
        console.error("Error loading MediaPipe scripts:", err);
    }
}

initFaceMesh();

// --- button: load image, draw it, send to FaceMesh ---
applyBtn.addEventListener("click", () => {
    const file = fileInput.files[0];
    if (!file) {
        alert("Choose a file first");
        return;
    }
    if (!faceMesh) {
        alert("FaceMesh not ready yet (still loading scripts?)");
        return;
    }

    const img = new Image();
    img.src = URL.createObjectURL(file);

    img.onload = () => {
        currentImage = img;

        // Display canvas (bigger, nice)
        const maxWidthDisplay = 600;
        const scaleDisplay = img.width > maxWidthDisplay
            ? maxWidthDisplay / img.width
            : 1;

        canvas.width = img.width * scaleDisplay;
        canvas.height = img.height * scaleDisplay;

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // Smaller canvas for FaceMesh speed
        const resizedForFM = resizeImageForFaceMesh(img);

        console.log("Sending image to FaceMesh...");
        sendStartTime = performance.now();

        faceMesh.send({ image: resizedForFM }).then(() => {
            console.log("FaceMesh.send() queued successfully");
        });
    };
});

// --- FaceMesh callback: nose-anchored sticker, no rotation ---
function onFaceResults(results) {
    const elapsed = performance.now() - sendStartTime;
    console.log(`⏱️ FaceMesh latency: ${elapsed.toFixed(2)} ms`, results);

    if (!results.multiFaceLandmarks || results.multiFaceLandmarks.length === 0) {
        console.warn("No face detected");
        return;
    }
    if (!currentImage) return;

    const lm = results.multiFaceLandmarks[0];

    // Landmarks are normalized [0,1], so we can map to our display canvas directly.

    // 1) Rough face width from all landmarks (for scale)
    let minX = 1, maxX = 0;
    for (const p of lm) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
    }
    const faceWidth = (maxX - minX) * canvas.width;

    // 2) Nose tip landmark (index 1)
    const nose = lm[1];
    const noseX = nose.x * canvas.width;
    const noseY = nose.y * canvas.height;

    // 3) Sticker size based on face width
    const stickerW = faceWidth * 1.05; // tweak 1.0–1.2 if needed
    const stickerH = stickerW * (dogEars.height / dogEars.width || 1);

    // 4) Where is the nose inside the PNG? (0–1 ratios)
    const noseAnchorX = 0.5;  // center horizontally
    const noseAnchorY = 0.60; // vertical nose position in PNG (0.55–0.65 range)

    // 5) Top-left so PNG nose sits on real nose
    const x = noseX - stickerW * noseAnchorX;
    const y = noseY - stickerH * noseAnchorY;

    // 6) Redraw image + sticker
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(currentImage, 0, 0, canvas.width, canvas.height);

    const drawSticker = () => ctx.drawImage(dogEars, x, y, stickerW, stickerH);

    if (dogEars.complete && dogEars.naturalWidth > 0) {
        drawSticker();
    } else {
        dogEars.onload = drawSticker;
    }
}
