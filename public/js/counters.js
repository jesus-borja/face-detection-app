import { EdgeCounter } from "./utils.js";

export class Counters {
    constructor(cfg) {
        this.eyes = new EdgeCounter({
            threshold: cfg.blink.earThreshold,
            minFrames: cfg.blink.minFrames,
            direction: "below",
        });
        this.mouth = new EdgeCounter({
            threshold: cfg.mouth.marThreshold,
            minFrames: cfg.mouth.minFrames,
            direction: "above",
        });
        this.brow = new EdgeCounter({
            threshold: cfg.brow.deltaThreshold,
            minFrames: cfg.brow.minFrames,
            direction: "above",
        });

        this.values = { eyes: 0, mouth: 0, brows: 0 };
    }
    step({ ear, mar, browDelta }) {
        this.values.eyes = this.eyes.step(ear ?? 1); // menor EAR -> parpadeo
        this.values.mouth = this.mouth.step(mar ?? 0); // mayor MAR -> apertura
        this.values.brows = this.brow.step(browDelta ?? 0);
        return this.values;
    }
    reset() {
        this.eyes.reset();
        this.mouth.reset();
        this.brow.reset();
        this.values = { eyes: 0, mouth: 0, brows: 0 };
    }
    exportJSON(meta = {}) {
        return JSON.stringify(
            {
                ...meta,
                counts: this.values,
                exportedAt: new Date().toISOString(),
            },
            null,
            2
        );
    }
    exportCSV(meta = {}) {
        const headers = ["key", "value"];
        const rows = Object.entries(this.values)
            .map(([k, v]) => `${k},${v}`)
            .join("\n");
        const metaRows = Object.entries(meta)
            .map(([k, v]) => `${k},${v}`)
            .join("\n");
        return `${headers.join(",")}\n${rows}\n${metaRows}`;
    }
}
