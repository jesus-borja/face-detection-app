import { ema, clamp } from "./utils.js";

let CASCADES_LOADED = false; // evita recargar/duplicar archivos en FS

/**
 * FaceTracker sin cv.VideoCapture:
 * - Dibuja el <video> en un canvas offscreen (this.feed).
 * - Copia ImageData → this.mat (CV_8UC4).
 * - Procesa en gris, detecta cara/ojos/boca con Haar.
 * - Calcula EAR/MAR y delta de cejas con warmup.
 */
export class FaceTracker {
    constructor(video, canvas, cfg) {
        this.video = video;
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.cfg = cfg;

        this.ready = false;

        // Clasificadores
        this.face = new cv.CascadeClassifier();
        this.eyes = new cv.CascadeClassifier();
        this.mouth = new cv.CascadeClassifier();

        // Buffers
        this.mat = null; // RGBA
        this.gray = null; // GRAY

        // Canvas offscreen para capturar del <video>
        this.feed = document.createElement("canvas");
        this.fctx = this.feed.getContext("2d", { willReadFrequently: true });

        // Suavizado / baseline cejas
        this.smoothed = { ear: null, mar: null, brow: null };
        this.baseline = { browTopEye: null };
        this.warmup = cfg.brow?.warmupFrames ?? 30;
        this.warmupLeft = this.warmup;

        this.drawOpts = cfg.draw ?? { faceRect: true, features: true };
    }

    async loadCascades() {
        if (CASCADES_LOADED) {
            // Ya están en el FS virtual y los clasificadores pueden volver a cargar por nombre
            this.face.load("face.xml");
            this.eyes.load("eyes.xml");
            this.mouth.load("mouth.xml");
            return;
        }

        const files = [
            {
                url: "./vendor/opencv/haarcascades/haarcascade_frontalface_default.xml",
                name: "face.xml",
            },
            {
                url: "./vendor/opencv/haarcascades/haarcascade_eye_tree_eyeglasses.xml",
                name: "eyes.xml",
            },
            {
                url: "./vendor/opencv/haarcascades/haarcascade_mcs_mouth.xml",
                name: "mouth.xml",
            },
        ];

        for (const f of files) {
            const res = await fetch(f.url);
            if (!res.ok) throw new Error(`No se pudo cargar ${f.url}`);
            const buf = new Uint8Array(await res.arrayBuffer());

            // Si ya existe, borramos; si no existe, FS_unlink fallará y lo ignoramos.
            try {
                cv.FS_unlink("/" + f.name);
            } catch (e) {}

            // Crear archivo en FS virtual
            try {
                cv.FS_createDataFile("/", f.name, buf, true, false);
            } catch (e) {
                // Si el error es porque ya existe, lo ignoramos
                // (por si algún navegador corrió el unlink de manera asíncrona)
                console.debug(
                    "[FS] createDataFile ya existía:",
                    f.name,
                    e?.message
                );
            }
        }

        // Cargar clasificadores desde el FS virtual
        this.face.load("face.xml");
        this.eyes.load("eyes.xml");
        this.mouth.load("mouth.xml");

        CASCADES_LOADED = true;
    }

    async init() {
        await this.loadCascades();
        this.ready = true;
    }

    dispose() {
        try {
            this.face?.delete();
            this.eyes?.delete();
            this.mouth?.delete();
            this.mat?.delete();
            this.gray?.delete();
        } catch {}
    }

    processOnce() {
        if (!this.ready) {
            return {
                ear: null,
                mar: null,
                browDelta: null,
                rect: null,
                eyes: [],
                mouth: [],
            };
        }

        const vw = this.video.videoWidth | 0;
        const vh = this.video.videoHeight | 0;
        if (vw === 0 || vh === 0) {
            // video aún no listo
            return {
                ear: null,
                mar: null,
                browDelta: null,
                rect: null,
                eyes: [],
                mouth: [],
            };
        }

        // Si cambia tamaño del video, re-crea buffers y canvas
        const needRecreate =
            !this.mat || this.mat.cols !== vw || this.mat.rows !== vh;
        if (needRecreate) {
            // liberar previos
            if (this.mat) this.mat.delete();
            if (this.gray) this.gray.delete();

            // sincronizar tamaños
            this.feed.width = vw;
            this.feed.height = vh;
            this.canvas.width = vw;
            this.canvas.height = vh;

            // recrear mats
            this.mat = new cv.Mat(vh, vw, cv.CV_8UC4);
            this.gray = new cv.Mat(vh, vw, cv.CV_8UC1);
        }

        // 1) Volcar frame del <video> al canvas offscreen
        try {
            this.fctx.drawImage(this.video, 0, 0, vw, vh);
        } catch {
            // a veces drawImage falla si el frame no está listo
            return {
                ear: null,
                mar: null,
                browDelta: null,
                rect: null,
                eyes: [],
                mouth: [],
            };
        }

        // 2) Copiar ImageData → this.mat (RGBA)
        const imgData = this.fctx.getImageData(0, 0, vw, vh);
        // this.mat.data es un Uint8Array del mismo tamaño que imgData.data
        this.mat.data.set(imgData.data);

        // 3) GRAY + equalize
        cv.cvtColor(this.mat, this.gray, cv.COLOR_RGBA2GRAY);
        cv.equalizeHist(this.gray, this.gray);

        // 4) Detecciones
        const faces = new cv.RectVector();
        const msize = new cv.Size(0, 0);
        this.face.detectMultiScale(this.gray, faces, 1.1, 3, 0, msize, msize);

        let ear = null,
            mar = null,
            browDelta = null;
        let rect = null,
            eyeRects = [],
            mouthRects = [];

        if (faces.size() > 0) {
            rect = faces.get(0);
            const fx = rect.x,
                fy = rect.y,
                fw = rect.width,
                fh = rect.height;

            // --- OJOS (ROI superior) ---
            const eyeRoi = new cv.Rect(fx, fy, fw, Math.round(fh * 0.55));
            const eyeMat = this.gray.roi(eyeRoi);
            const ev = new cv.RectVector();
            this.eyes.detectMultiScale(eyeMat, ev, 1.1, 3, 0, msize, msize);
            if (ev.size() > 0) {
                let best = ev.get(0);
                for (let i = 1; i < ev.size(); i++) {
                    const r = ev.get(i);
                    if (r.width * r.height > best.width * best.height) best = r;
                }
                ear = clamp(best.height / best.width, 0, 1); // más chico -> ojo cerrado
                eyeRects.push(
                    new cv.Rect(
                        eyeRoi.x + best.x,
                        eyeRoi.y + best.y,
                        best.width,
                        best.height
                    )
                );
            }
            ev.delete();
            eyeMat.delete();

            // --- BOCA (ROI inferior) ---
            const mouthRoi = new cv.Rect(
                fx,
                fy + Math.round(fh * 0.55),
                fw,
                Math.round(fh * 0.45)
            );
            const mouthMat = this.gray.roi(mouthRoi);
            const mv = new cv.RectVector();
            this.mouth.detectMultiScale(mouthMat, mv, 1.2, 3, 0, msize, msize);
            if (mv.size() > 0) {
                let best = mv.get(0);
                for (let i = 1; i < mv.size(); i++) {
                    const r = mv.get(i);
                    if (r.width * r.height > best.width * best.height) best = r;
                }
                mar = clamp(best.height / best.width, 0, 1.5); // más grande -> boca abierta
                mouthRects.push(
                    new cv.Rect(
                        mouthRoi.x + best.x,
                        mouthRoi.y + best.y,
                        best.width,
                        best.height
                    )
                );
            }
            mv.delete();
            mouthMat.delete();

            // --- CEJAS (delta normalizado) ---
            if (eyeRects.length > 0) {
                const topEyeY = eyeRects[0].y;
                const distNorm = clamp((topEyeY - fy) / fh, 0, 1);
                if (this.warmupLeft > 0) {
                    this.baseline.browTopEye = ema(
                        this.baseline.browTopEye,
                        distNorm,
                        0.2
                    );
                    this.warmupLeft--;
                    browDelta = 0;
                } else {
                    const base = this.baseline.browTopEye ?? distNorm;
                    browDelta = clamp(base - distNorm, -1, 1); // positivo cuando sube ceja
                }
            }

            // --- Dibujos ---
            if (this.drawOpts.faceRect && rect) {
                cv.rectangle(
                    this.mat,
                    new cv.Point(fx, fy),
                    new cv.Point(fx + fw, fy + fh),
                    [0, 255, 0, 255],
                    2
                );
            }
            if (this.drawOpts.features) {
                for (const r of eyeRects)
                    cv.rectangle(
                        this.mat,
                        new cv.Point(r.x, r.y),
                        new cv.Point(r.x + r.width, r.y + r.height),
                        [255, 0, 0, 255],
                        2
                    );
                for (const r of mouthRects)
                    cv.rectangle(
                        this.mat,
                        new cv.Point(r.x, r.y),
                        new cv.Point(r.x + r.width, r.y + r.height),
                        [0, 0, 255, 255],
                        2
                    );
            }
        }

        // 5) Mostrar en overlay
        cv.imshow(this.canvas, this.mat);
        faces.delete();
        msize.delete?.();

        return { ear, mar, browDelta, rect, eyes: eyeRects, mouth: mouthRects };
    }
}
