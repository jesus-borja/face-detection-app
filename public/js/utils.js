export const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

export function ema(prev, next, alpha = 0.6) {
    if (prev == null) return next;
    return alpha * next + (1 - alpha) * prev;
}

export class FrameGate {
    constructor(targetFps = 24) {
        this.frameMs = 1000 / targetFps;
        this.last = 0;
    }
    allow(ts) {
        if (ts - this.last >= this.frameMs) {
            this.last = ts;
            return true;
        }
        return false;
    }
}

export class EdgeCounter {
    // Cuenta eventos cuando una métrica cruza un umbral en la dirección indicada
    constructor({ threshold, minFrames = 2, direction = "below" }) {
        this.t = threshold;
        this.minF = minFrames;
        this.dir = direction;
        this.win = 0;
        this.count = 0;
        this.state = false;
    }
    step(value) {
        const active = this.dir === "below" ? value < this.t : value > this.t;
        if (active) this.win++;
        else this.win = 0;
        // flanco: cuando entra a activo por primera vez cumpliendo minFrames
        if (!this.state && this.win >= this.minF) {
            this.count++;
            this.state = true;
        }
        if (!active) this.state = false;
        return this.count;
    }
    reset() {
        this.win = 0;
        this.count = 0;
        this.state = false;
    }
}
