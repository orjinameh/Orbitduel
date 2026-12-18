/// <reference lib="webworker" />
import { Noir } from "@noir-lang/noir_js";
import { UltraHonkBackend } from "@aztec/bb.js";
import circuit from "../../../circuits/shot_response/target/shot_response.json";

type Inputs = Record<string, string | string[]>;

async function proveOnce(inputs: Inputs, label: string) {
    const t0 = performance.now();
    const noir = new Noir(circuit as never);
    const t1 = performance.now();
    const { witness } = await noir.execute(inputs as never);
    const t2 = performance.now();
    const backend = new UltraHonkBackend((circuit as { bytecode: string }).bytecode, {
        threads: 1,
    });
    const proof = await backend.generateProof(witness, { keccak: true });
    const t3 = performance.now();
    const ok = await backend.verifyProof(proof, { keccak: true });
    const t4 = performance.now();
    await backend.destroy();
    return {
        label,
        noirInitMs: +(t1 - t0).toFixed(1),
        witnessMs: +(t2 - t1).toFixed(1),
        proveMs: +(t3 - t2).toFixed(1),
        verifyMs: +(t4 - t3).toFixed(1),
        totalMs: +(t4 - t0).toFixed(1),
        proofBytes: proof.proof.length,
        verified: ok,
        proofHexPrefix: Array.from(proof.proof.slice(0, 8)).map((b) => b.toString(16).padStart(2, "0")).join(""),
        publicInputs: proof.publicInputs,
        proof: Array.from(proof.proof),
    };
}

self.onmessage = async (ev: MessageEvent<{ inputs: Inputs }>) => {
    try {
        const cold = await proveOnce(ev.data.inputs, "cold");
        const warm = await proveOnce(ev.data.inputs, "warm");
        self.postMessage({ ok: true, cold, warm });
    } catch (err) {
        self.postMessage({ ok: false, error: String(err), stack: (err as Error)?.stack });
    }
};
