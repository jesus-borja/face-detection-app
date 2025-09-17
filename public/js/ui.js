let statusEl, perfEl, eyesEl, browsEl, mouthEl, toastHost;
let dbgEAR, dbgMAR, dbgBROW;

export function initUI() {
    statusEl = document.getElementById("statusText");
    perfEl = document.getElementById("perfText");
    eyesEl = document.getElementById("countEyes");
    browsEl = document.getElementById("countBrows");
    mouthEl = document.getElementById("countMouth");
    toastHost = document.getElementById("toastHost");
    dbgEAR = document.getElementById("dbgEAR");
    dbgMAR = document.getElementById("dbgMAR");
    dbgBROW = document.getElementById("dbgBROW");
}

export function setStatus(text) {
    statusEl.textContent = `Estado: ${text}`;
}
export function setFPS(text) {
    perfEl.textContent = text;
}

export function updateCounts({ eyes, brows, mouth }) {
    eyesEl.textContent = eyes;
    browsEl.textContent = brows;
    mouthEl.textContent = mouth;
}

export function updateDebug({ ear, mar, browDelta }) {
    if (dbgEAR) dbgEAR.textContent = ear?.toFixed(3) ?? "—";
    if (dbgMAR) dbgMAR.textContent = mar?.toFixed(3) ?? "—";
    if (dbgBROW) dbgBROW.textContent = browDelta?.toFixed(3) ?? "—";
}

export function toast(msg) {
    const el = document.createElement("div");
    el.className = "alert alert-info py-2 px-3 my-1";
    el.textContent = msg;
    toastHost.appendChild(el);
    setTimeout(() => el.remove(), 3000);
}
