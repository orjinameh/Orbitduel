import ProveWorker from "./worker?worker";

const out = document.getElementById("out") as HTMLPreElement;
const run = document.getElementById("run") as HTMLButtonElement;

// Same demo board as circuits/shot_response/Prover.toml.
const board = [
    "1", "1", "1", "0", "0", "0",
    "0", "0", "0", "0", "0", "0",
    "0", "1", "1", "0", "0", "0",
    "0", "0", "0", "0", "0", "0",
    "0", "0", "0", "0", "1", "0",
    "0", "0", "0", "0", "1", "0",
];
const inputs = {
    board,
    salt: "123456789",
    commitment: "0x0450b016d8447a4f116c6f25902e4535dc393ccd8d8b811aa4f51e552d7ae305",
    x: "1",
    y: "0",
    result: "1",
};

run.addEventListener("click", () => {
    run.disabled = true;
    out.textContent = "proving in Web Worker...";
    const worker = new ProveWorker();
    const started = performance.now();
    worker.onmessage = (ev: MessageEvent) => {
        const { cold, warm, ok, error, stack } = ev.data;
        if (!ok) {
            out.textContent = `ERROR: ${error}\n${stack ?? ""}`;
            (window as unknown as Record<string, unknown>).__spikeResult = ev.data;
            run.disabled = false;
            return;
        }
        const summary = {
            wallMs: +(performance.now() - started).toFixed(1),
            cold: { ...cold, proof: undefined },
            warm: { ...warm, proof: undefined },
        };
        out.textContent = JSON.stringify(summary, null, 2);
        (window as unknown as Record<string, unknown>).__spikeResult = {
            ...summary,
            coldProof: cold.proof,
            warmProof: warm.proof,
        };
        run.disabled = false;
        worker.terminate();
    };
    worker.onerror = (e) => {
        out.textContent = `WORKER ERROR: ${e.message}`;
        (window as unknown as Record<string, unknown>).__spikeResult = { ok: false, error: e.message };
        run.disabled = false;
    };
    worker.postMessage({ inputs });
});
