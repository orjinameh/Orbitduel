import { Networks, Keypair } from "@stellar/stellar-sdk";
import {
  SmartAccountKit,
  MemoryStorage,
  createCallContractContext,
  createEd25519Signer,
  createDelegatedSigner,
} from "smart-account-kit";

const RPC_URL = "https://soroban-testnet.stellar.org";
const ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
const ED25519_VERIFIER = "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const GAME_CONTRACT = "CC4JQHXBYRSIBHY5U2TA5ZO7FFPHHP46EKERZ3LRRRL6JMVPA7H5LMQ2";
const RECIPIENT = "GDOAYV7XFZ5HRZUWG6AOVFR3V3SKLSJBSGVM4WT5M7YFT23DF2SXSXBO";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hexToBytes = (hex) =>
  Uint8Array.from(hex.match(/.{2}/g).map((b) => parseInt(b, 16)));

const state = { kit: null, logs: [], webauthn: { create: 0, get: 0 } };
if (typeof navigator !== "undefined" && navigator.credentials) {
  const origCreate = navigator.credentials.create?.bind(navigator.credentials);
  const origGet = navigator.credentials.get?.bind(navigator.credentials);
  if (origCreate) {
    navigator.credentials.create = async (...args) => {
      state.webauthn.create += 1;
      log(`navigator.credentials.create() call #${state.webauthn.create}`);
      return origCreate(...args);
    };
  }
  if (origGet) {
    navigator.credentials.get = async (...args) => {
      state.webauthn.get += 1;
      log(`navigator.credentials.get() call #${state.webauthn.get}`);
      return origGet(...args);
    };
  }
}
function log(msg) {
  const line = `${new Date().toISOString()} ${msg}`;
  state.logs.push(line);
  document.getElementById("log").textContent = state.logs.join("\n");
  console.log(line);
}

window.__spike = { state, log };

window.__runMain = async function runMain(opts = {}) {
  const out = { steps: [], errors: [] };
  const step = (name, data) => {
    const entry = { name, ...data };
    out.steps.push(entry);
    log(`${name}: ${JSON.stringify(data)}`);
    return entry;
  };
  try {
    const kit = new SmartAccountKit({
      rpcUrl: RPC_URL,
      networkPassphrase: Networks.TESTNET,
      accountWasmHash: ACCOUNT_WASM_HASH,
      webauthnVerifierAddress: WEBAUTHN_VERIFIER,
      ed25519VerifierAddress: ED25519_VERIFIER,
      relayerUrl: "http://127.0.0.1:8787",
      storage: new MemoryStorage(),
      rpId: "localhost",
      rpName: "Orbit Duel Spike",
      allowedOrigins: ["http://localhost:5199"],
      indexerUrl: false,
    });
    state.kit = kit;

    log("createWallet: starting (WebAuthn create + deploy via Channels relayer)");
    const created = await kit.createWallet("Orbit Duel Spike", "orbit-spike-user", {
      autoSubmit: true,
      autoFund: true,
      nativeTokenContract: XLM_SAC,
    });
    out.wallet = { contractId: created.contractId, credentialId: created.credentialId };
    step("wallet_created", {
      ...out.wallet,
      deploySuccess: created.submitResult?.success,
      deployHash: created.submitResult?.hash,
      deployError: created.submitResult?.success ? undefined : created.submitResult?.error?.message,
      fundSuccess: created.fundResult?.success,
      fundHash: created.fundResult?.hash,
      fundError: created.fundResult?.success ? undefined : created.fundResult?.error?.message,
    });
    if (!created.submitResult?.success) {
      out.errors.push({ at: "deploy", error: created.submitResult?.error?.message || "deployment failed" });
      return out;
    }

    // Ephemeral browser session key (Ed25519 keypair generated in-page, kept in sessionStorage only)
    const sessionKeypair = Keypair.random();
    sessionStorage.setItem("orbit_duel_session_secret", sessionKeypair.secret());
    out.session = {
      address: sessionKeypair.publicKey(),
      storage: "sessionStorage (ephemeral; not the passkey)",
    };
    const { address: sessionAddress, publicKey: sessionPubHex } =
      kit.externalSigners.addEd25519FromSecret(sessionKeypair.secret());
    step("session_key_generated", { address: sessionAddress, publicKey: sessionPubHex });

    // Read ledger sequence to set an expiry on the session rule
    const latest = await kit.rpc.getLatestLedger();
    const ruleCountBefore = await kit.rules.count();
    const ruleId = ruleCountBefore;
    const ttlLedgers = opts.ttlLedgers ?? 720;
    const validUntil = latest.sequence + ttlLedgers;
    out.sessionRule = { ruleId, validUntil, currentLedger: latest.sequence, context: `CallContract(${XLM_SAC})` };

    const ed25519Signer = createEd25519Signer(ED25519_VERIFIER, hexToBytes(sessionPubHex));
    const addRuleTx = await kit.rules.add(
      createCallContractContext(XLM_SAC),
      "orbit-session",
      [ed25519Signer],
      new Map(),
      validUntil
    );
    log(`rules.add built; signing admin tx with passkey...`);
    const addRuleRes = await kit.signAndSubmitAdmin(addRuleTx);
    out.webauthnAfterRuleSetup = { ...state.webauthn };
    step("session_rule_added", {
      success: addRuleRes.success,
      hash: addRuleRes.hash,
      error: addRuleRes.success ? undefined : addRuleRes.error?.message,
      ruleId,
      validUntil,
    });
    if (!addRuleRes.success) {
      out.errors.push({ at: "addRule", error: addRuleRes.error?.message });
      return out;
    }

    // Read the rule back from chain
    try {
      const rule = await kit.rules.get(ruleId);
      out.ruleOnChain = JSON.stringify(rule, (k, v) => (typeof v === "bigint" ? v.toString() : v)).slice(0, 1200);
      step("rule_read_back", { ruleId, ok: true });
    } catch (e) {
      step("rule_read_back", { ruleId, ok: false, error: String(e?.message || e) });
    }

    // Use session key (no passkey prompt) for a token transfer scoped to the rule
    const selected = [
      {
        type: "ed25519",
        ed25519PublicKey: sessionPubHex,
        signer: ed25519Signer,
        label: "orbit-session",
      },
    ];
    log("multiSigners.transfer with ephemeral Ed25519 session key (no WebAuthn prompt)...");
    const transferRes = await kit.multiSigners.transfer(XLM_SAC, RECIPIENT, 0.1, selected, {
      resolveContextRuleIds: () => [ruleId],
      onLog: (m) => log(`  multiSigners: ${m}`),
    });
    step("session_transfer", {
      success: transferRes.success,
      hash: transferRes.hash,
      error: transferRes.success ? undefined : transferRes.error?.message,
      amount: "0.1 XLM",
      from: out.wallet.contractId,
      to: RECIPIENT,
      webauthnCeremoniesDuringTransfer: state.webauthn,
    });
    if (!transferRes.success) out.errors.push({ at: "sessionTransfer", error: transferRes.error?.message });

    // Negative check: same session key must not authorize a call outside its CallContract scope
    // (try a smart-account admin mutation with the session signer; should fail)
    try {
      const adminTx = await kit.rules.add(
        createCallContractContext(GAME_CONTRACT),
        "should-fail",
        [createEd25519Signer(ED25519_VERIFIER, hexToBytes(sessionPubHex))],
        new Map(),
        latest.sequence + 500
      );
      const badRes = await kit.multiSigners.adminOperation(adminTx, selected, {
        resolveContextRuleIds: () => [ruleId],
      });
      step("out_of_scope_rejected", {
        success: badRes.success,
        hash: badRes.hash,
        error: badRes.success ? undefined : badRes.error?.message,
      });
    } catch (e) {
      step("out_of_scope_rejected", { success: false, error: String(e?.message || e) });
    }

    out.ok = true;
    return out;
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    out.errors.push({ at: "top", error: msg, stack: e?.stack?.slice(0, 800) });
    log(`ERROR: ${msg}`);
    return out;
  }
};

window.__tryExpiredTransfer = async function tryExpiredTransfer(ruleId) {
  const out = { steps: [], errors: [] };
  try {
    const kit = state.kit;
    const secret = sessionStorage.getItem("orbit_duel_session_secret");
    if (!secret) throw new Error("no session key in sessionStorage");
    const { publicKey: pubHex } = kit.externalSigners.addEd25519FromSecret(secret);
    const ed25519Signer = createEd25519Signer(ED25519_VERIFIER, hexToBytes(pubHex));
    const latest = await kit.rpc.getLatestLedger();
    log(`ledger ${latest.sequence}; attempting session transfer under expired rule ${ruleId}`);
    const selected = [{ type: "ed25519", ed25519PublicKey: pubHex, signer: ed25519Signer }];
    const res = await kit.multiSigners.transfer(XLM_SAC, RECIPIENT, 0.1, selected, {
      resolveContextRuleIds: () => [ruleId],
    });
    out.result = {
      success: res.success,
      hash: res.hash,
      error: res.success ? undefined : res.error?.message,
      code: res.success ? undefined : res.error?.code,
    };
    out.ledger = latest.sequence;
    out.webauthn = { ...state.webauthn };
    return out;
  } catch (e) {
    out.errors.push({ error: String(e?.message || e) });
    return out;
  }
};

log("spike page loaded");
