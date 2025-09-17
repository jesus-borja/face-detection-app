import { loadPartial, loadConfig, saveSession } from "./api.js";
import {
    initUI,
    setStatus,
    setFPS,
    updateCounts,
    updateDebug,
    toast,
} from "./ui.js";
import { FrameGate } from "./utils.js";
import { Counters } from "./counters.js";
import { FaceTracker } from "./face-tracker.js";

const els = {};
let cfg, counters, tracker, gate, animId;
let startedAt = null;

async function waitOpenCV() {
    return new Promise((res) => {
        if (cv && cv.getBuildInformation) return res();
        cv["onRuntimeInitialized"] = res;
        console.log("seems OK: ", res);
    });
}

async function setup() {
    await loadPartial("#navbar", "./partials/navbar.html");
    await loadPartial("#footer", "./partials/footer.html");
    initUI();
    setStatus("cargando configuración…");
    cfg = await loadConfig("./data/config.json");
    gate = new FrameGate(cfg.fps);
    setStatus("listo");

    els.video = document.getElementById("video");
    els.canvas = document.getElementById("overlay");
    els.btnStart = document.getElementById("btnStart");
    els.btnStop = document.getElementById("btnStop");
    els.btnReset = document.getElementById("btnReset");
    els.chkSave = document.getElementById("chkSaveSession");
    els.btnExportJSON = document.getElementById("btnExportJSON");
    els.btnExportCSV = document.getElementById("btnExportCSV");

    els.btnStart.addEventListener("click", start);
    els.btnStop.addEventListener("click", stop);
    els.btnReset.addEventListener("click", resetCounters);
    els.btnExportJSON.addEventListener("click", () => exportFile("json"));
    els.btnExportCSV.addEventListener("click", () => exportFile("csv"));
}

async function start() {
    els.btnStart.disabled = true;
    setStatus("inicializando OpenCV…");
    await waitOpenCV();

    setStatus("pidiendo acceso a cámara…");
    const stream = await navigator.mediaDevices.getUserMedia({
        video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
        },
        audio: false,
    });
    els.video.srcObject = stream;
    await els.video.play();

    await els.video.play();
    await waitVideoReady(els.video);

    setStatus("cargando clasificadores…");
    tracker = new FaceTracker(els.video, els.canvas, cfg);
    await tracker.init();

    counters = new Counters(cfg);
    startedAt = new Date().toISOString();

    els.btnStop.disabled = false;
    loop();
}

function loop(ts = 0) {
    animId = requestAnimationFrame(loop);
    if (!gate.allow(ts)) return;

    // si el video pierde dimensiones (cambio de cámara, pausa), no proceses
    if (
        !els.video ||
        els.video.videoWidth === 0 ||
        els.video.videoHeight === 0
    ) {
        setFPS(`— fps`);
        return;
    }

    const t0 = performance.now();
    const { ear, mar, browDelta } = tracker.processOnce();

    const values = counters.step({ ear, mar, browDelta });
    updateCounts(values);
    updateDebug({ ear: ear ?? 0, mar: mar ?? 0, browDelta: browDelta ?? 0 });

    const dt = performance.now() - t0;
    const fps = (1000 / Math.max(dt, 1)).toFixed(0);
    setFPS(`${fps} fps`);
    setStatus("procesando");
}

async function stop() {
    cancelAnimationFrame(animId);
    setStatus("detenido");
    els.btnStart.disabled = false;
    els.btnStop.disabled = true;

    if (els.video?.srcObject) {
        els.video.srcObject.getTracks().forEach((t) => t.stop());
        els.video.srcObject = null;
    }
    tracker?.dispose();
    tracker = null;

    if (els.chkSave.checked) {
        const ok = await saveSession("/api/sessions", {
            startedAt,
            endedAt: new Date().toISOString(),
            counts: counters?.values ?? {},
            deviceInfo: { userAgent: navigator.userAgent },
        });
        toast(ok ? "Sesión guardada" : "No se pudo guardar (sin backend)");
    }
}

function resetCounters() {
    counters?.reset();
    updateCounts({ eyes: 0, brows: 0, mouth: 0 });
    toast("Contadores reiniciados");
}

function exportFile(kind = "json") {
    const meta = { startedAt, now: new Date().toISOString() };
    const content =
        kind === "json" ? counters.exportJSON(meta) : counters.exportCSV(meta);
    const blob = new Blob([content], {
        type: kind === "json" ? "application/json" : "text/csv",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `face-metrics.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
}

// útil para esperar a que video tenga width/height válidos
async function waitVideoReady(video) {
    // si ya tiene metadata y dimensiones, salimos
    if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0)
        return;
    await new Promise((resolve) => {
        const onReady = () => {
            if (video.videoWidth > 0 && video.videoHeight > 0) {
                video.removeEventListener("loadedmetadata", onReady);
                video.removeEventListener("loadeddata", onReady);
                video.removeEventListener("canplay", onReady);
                resolve();
            }
        };
        video.addEventListener("loadedmetadata", onReady);
        video.addEventListener("loadeddata", onReady);
        video.addEventListener("canplay", onReady);
    });
}

window.addEventListener("DOMContentLoaded", setup);
