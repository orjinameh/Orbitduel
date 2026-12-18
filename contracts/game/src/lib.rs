#![no_std]
//! Orbit Duel game contract (Groth16 fleet-legality commitments).
//!
//! At commit time each player submits:
//!   - a Poseidon Merkle root over 64 leaves (36 salted board cells + 28
//!     constant-zero padding leaves), and
//!   - a Groth16 proof that the private board is a legal 3/2/2 fleet and that
//!     the public root binds to this match id and this player's address hash.
//!
//! The verifying key is pinned in contract storage by the constructor and is
//! never accepted as a caller argument. `respond` opens one Poseidon leaf plus
//! its 6-level Merkle path using Soroban's native Poseidon permutation. The
//! board is never revealed; the pot settles immediately at 7 hits, or by a
//! timeout claim when a player fails to commit / fire / respond.

use soroban_sdk::{
    contract, contractimpl, contracttype, token,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    vec, Address, Bytes, BytesN, Env, Vec,
};

mod poseidon;
mod poseidon_constants;
#[cfg(test)]
mod test_fixtures;
#[cfg(test)]
mod tests;

const GRID: u32 = 6;
const CELLS: u32 = 36;
const DEPTH: u32 = 6;
const SHIP_CELLS: u32 = 7;
const PATH_BYTES: u32 = DEPTH * 32; // 192
const PROOF_BYTES: usize = 256; // A(64) || B(128) || C(64)
const VK_BYTES: usize = 704; // alpha(64) || beta(128) || gamma(128) || delta(128) || 4*IC(64)
const PUBLIC_SIGNALS: u32 = 3; // [root, matchId, addressHash]
const DEFAULT_TIMEOUT: u64 = 60;

// BN254 base field modulus p (big-endian).
const BN254_FP_MODULUS_BE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x97, 0x81, 0x6a, 0x91, 0x68, 0x71, 0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c, 0xfd, 0x47,
];

// BN254 scalar field modulus r (big-endian).
const BN254_FR_MODULUS_BE: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Phase {
    Open,
    Committing,
    Playing,
    Finished,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Shot {
    pub attacker: Address,
    pub x: u32,
    pub y: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Move {
    pub attacker: Address,
    pub defender: Address,
    pub x: u32,
    pub y: u32,
    pub result: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VerifyingKey {
    pub alpha: BytesN<64>,
    pub beta: BytesN<128>,
    pub gamma: BytesN<128>,
    pub delta: BytesN<128>,
    pub ic: Vec<BytesN<64>>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MatchState {
    pub id: u64,
    pub player_a: Address,
    pub player_b: Option<Address>,
    pub asset: Address,
    pub stake: i128,
    pub timeout: u64,
    pub phase: Phase,
    pub turn: Address,
    pub has_pending: bool,
    pub pending_attacker: Address,
    pub pending_x: u32,
    pub pending_y: u32,
    pub commitment_a: Option<BytesN<32>>,
    pub commitment_b: Option<BytesN<32>>,
    pub hits_on_a: u32,
    pub hits_on_b: u32,
    pub fired_on_a: u64,
    pub fired_on_b: u64,
    pub winner: Option<Address>,
    pub deadline: u64,
    pub moves: Vec<Move>,
}

#[contracttype]
enum DataKey {
    NextMatch,
    Match(u64),
    VerifyingKey,
}

#[contract]
pub struct GameContract;

#[contractimpl]
impl GameContract {
    /// Deploy-time initialization: pin the Groth16 verifying key in instance
    /// storage. There is no setter, so callers can never override the key.
    pub fn __constructor(env: Env, verifying_key: BytesN<VK_BYTES>) {
        let vk = parse_vk(&env, &verifying_key);
        validate_vk(&env, &vk);
        env.storage().instance().set(&DataKey::VerifyingKey, &vk);
    }

    pub fn create_match(
        env: Env,
        creator: Address,
        asset: Address,
        stake: i128,
        timeout: u64,
    ) -> u64 {
        creator.require_auth();
        assert!(stake > 0, "stake must be positive");
        let timeout = if timeout == 0 { DEFAULT_TIMEOUT } else { timeout };

        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextMatch)
            .unwrap_or(0);
        env.storage().instance().set(&DataKey::NextMatch, &(id + 1));

        let now = env.ledger().timestamp();
        let state = MatchState {
            id,
            player_a: creator.clone(),
            player_b: None,
            asset: asset.clone(),
            stake,
            timeout,
            phase: Phase::Open,
            turn: creator.clone(),
            has_pending: false,
            pending_attacker: creator.clone(),
            pending_x: 0,
            pending_y: 0,
            commitment_a: None,
            commitment_b: None,
            hits_on_a: 0,
            hits_on_b: 0,
            fired_on_a: 0,
            fired_on_b: 0,
            winner: None,
            deadline: now + timeout,
            moves: vec![&env],
        };
        save(&env, &state);

        token::Client::new(&env, &asset).transfer(&creator, &env.current_contract_address(), &stake);
        id
    }

    pub fn join_match(env: Env, player: Address, match_id: u64) {
        player.require_auth();
        let mut m = load(&env, match_id);
        assert!(m.phase == Phase::Open, "match not open");
        assert!(m.player_b.is_none(), "already joined");
        assert!(player != m.player_a, "cannot join own match");

        token::Client::new(&env, &m.asset).transfer(&player, &env.current_contract_address(), &m.stake);
        m.player_b = Some(player);
        m.phase = Phase::Committing;
        m.turn = m.player_a.clone();
        m.deadline = env.ledger().timestamp() + m.timeout;
        save(&env, &m);
    }

    /// Commit a Poseidon Merkle root with a Groth16 proof that the hidden
    /// board is a legal 3/2/2 fleet bound to (root, match_id, player address).
    /// Panics on invalid proof, malformed/zero points, wrong match/player, or
    /// a root equal to the opponent's committed root.
    pub fn commit_board(
        env: Env,
        player: Address,
        match_id: u64,
        root: BytesN<32>,
        proof: BytesN<PROOF_BYTES>,
    ) {
        player.require_auth();
        let mut m = load(&env, match_id);
        assert!(m.phase == Phase::Committing, "not committing phase");

        let is_a = player == m.player_a;
        if !is_a {
            assert!(Some(player.clone()) == m.player_b, "not a player");
            assert!(m.commitment_b.is_none(), "already committed");
            if let Some(other) = &m.commitment_a {
                assert!(*other != root, "duplicate commitment root");
            }
        } else {
            assert!(m.commitment_a.is_none(), "already committed");
            if let Some(other) = &m.commitment_b {
                assert!(*other != root, "duplicate commitment root");
            }
        }

        let vk: VerifyingKey = env
            .storage()
            .instance()
            .get(&DataKey::VerifyingKey)
            .expect("verifying key not initialized");
        let ok = verify_groth16(&env, &vk, &root, match_id, &player, &proof);
        assert!(ok, "invalid Groth16 proof");

        if is_a {
            m.commitment_a = Some(root);
        } else {
            m.commitment_b = Some(root);
        }

        if m.commitment_a.is_some() && m.commitment_b.is_some() {
            m.phase = Phase::Playing;
            m.turn = m.player_a.clone();
        }
        m.deadline = env.ledger().timestamp() + m.timeout;
        save(&env, &m);
    }

    pub fn fire(env: Env, attacker: Address, match_id: u64, x: u32, y: u32) {
        attacker.require_auth();
        let mut m = load(&env, match_id);
        assert!(m.phase == Phase::Playing, "not playing");
        assert!(!m.has_pending, "awaiting response to previous shot");
        assert!(attacker == m.turn, "not your turn");
        assert!(x < GRID && y < GRID, "shot out of bounds");

        let defender = other_player(&m, &attacker);
        let idx = y * GRID + x;
        let fired = if defender == m.player_a {
            m.fired_on_a
        } else {
            m.fired_on_b
        };
        assert!((fired & (1u64 << idx)) == 0, "cell already fired");

        m.has_pending = true;
        m.pending_attacker = attacker;
        m.pending_x = x;
        m.pending_y = y;
        m.deadline = env.ledger().timestamp() + m.timeout;
        save(&env, &m);
    }

    /// Defender opens the committed Poseidon leaf for the pending shot.
    /// PANICS on any mismatch (wrong root, wrong bit, bad path/length, wrong actor).
    pub fn respond(
        env: Env,
        defender: Address,
        match_id: u64,
        result: u32,
        salt: BytesN<32>,
        merkle_path: Bytes,
    ) {
        defender.require_auth();
        let mut m = load(&env, match_id);
        assert!(m.phase == Phase::Playing, "not playing");
        assert!(m.has_pending, "no pending shot");
        let attacker = m.pending_attacker.clone();
        let sx = m.pending_x;
        let sy = m.pending_y;
        assert!(defender == other_player(&m, &attacker), "not the defender");
        assert!(result <= 1, "result must be 0 or 1");
        assert!(merkle_path.len() == PATH_BYTES, "bad merkle path length");

        let commitment = commitment_of(&m, &defender).expect("no commitment");
        let idx = sy * GRID + sx;
        assert!(idx < CELLS, "shot out of bounds");
        let root = poseidon_root_from_leaf(&env, result, &salt, idx, &merkle_path);
        assert!(root == commitment, "merkle opening mismatch");

        let bit = 1u64 << idx;
        let hit = result == 1;
        if defender == m.player_a {
            m.fired_on_a |= bit;
            if hit {
                m.hits_on_a += 1;
            }
        } else {
            m.fired_on_b |= bit;
            if hit {
                m.hits_on_b += 1;
            }
        }

        m.moves.push_back(Move {
            attacker: attacker.clone(),
            defender: defender.clone(),
            x: sx,
            y: sy,
            result,
        });
        m.has_pending = false;
        m.deadline = env.ledger().timestamp() + m.timeout;

        let hits = if defender == m.player_a {
            m.hits_on_a
        } else {
            m.hits_on_b
        };
        if hits == SHIP_CELLS {
            finish(&env, &mut m, &attacker);
        } else {
            // Players alternate firing.
            m.turn = defender;
            save(&env, &m);
        }
    }

    /// Opponent claims a timeout win when `inactive` failed to perform the
    /// required action (commit / fire / respond) before the deadline.
    pub fn claim_timeout(env: Env, caller: Address, match_id: u64, inactive: Address) {
        caller.require_auth();
        let mut m = load(&env, match_id);
        assert!(m.phase != Phase::Finished && m.phase != Phase::Cancelled && m.phase != Phase::Open, "no active match");
        assert!(caller == m.player_a || Some(caller.clone()) == m.player_b, "not a player");
        assert!(inactive != caller, "cannot claim against self");
        assert!(inactive == m.player_a || Some(inactive.clone()) == m.player_b, "inactive not a player");
        assert!(env.ledger().timestamp() >= m.deadline, "timeout not reached");

        let must_act = match m.phase {
            Phase::Committing => {
                if inactive == m.player_a {
                    m.commitment_a.is_none()
                } else {
                    m.commitment_b.is_none()
                }
            }
            Phase::Playing => {
                if m.has_pending {
                    inactive != m.pending_attacker // defender must respond
                } else {
                    inactive == m.turn // turn player must fire
                }
            }
            _ => false,
        };
        assert!(must_act, "inactive player is not the one who must act");
        finish(&env, &mut m, &caller);
    }

    pub fn cancel_unjoined(env: Env, creator: Address, match_id: u64) {
        creator.require_auth();
        let mut m = load(&env, match_id);
        assert!(m.phase == Phase::Open, "match not open");
        assert!(m.player_b.is_none(), "match already joined");
        assert!(creator == m.player_a, "not creator");
        let refund = m.stake;
        token::Client::new(&env, &m.asset).transfer(&env.current_contract_address(), &creator, &refund);
        m.phase = Phase::Cancelled;
        m.winner = None;
        save(&env, &m);
    }

    pub fn get_match(env: Env, match_id: u64) -> MatchState {
        load(&env, match_id)
    }

    pub fn get_moves(env: Env, match_id: u64) -> Vec<Move> {
        load(&env, match_id).moves
    }
}

fn save(env: &Env, m: &MatchState) {
    let key = DataKey::Match(m.id);
    env.storage().persistent().set(&key, m);
    env.storage().persistent().extend_ttl(&key, 100, 200_000);
}

fn load(env: &Env, match_id: u64) -> MatchState {
    env.storage()
        .persistent()
        .get(&DataKey::Match(match_id))
        .expect("match not found")
}

fn other_player(m: &MatchState, player: &Address) -> Address {
    if *player == m.player_a {
        m.player_b.clone().expect("no player b")
    } else {
        assert!(Some(player.clone()) == m.player_b, "not a player");
        m.player_a.clone()
    }
}

fn commitment_of(m: &MatchState, player: &Address) -> Option<BytesN<32>> {
    if *player == m.player_a {
        m.commitment_a.clone()
    } else {
        m.commitment_b.clone()
    }
}

fn finish(env: &Env, m: &mut MatchState, winner: &Address) {
    let pot = m.stake * 2;
    token::Client::new(env, &m.asset).transfer(&env.current_contract_address(), winner, &pot);
    m.phase = Phase::Finished;
    m.winner = Some(winner.clone());
    m.has_pending = false;
    save(env, m);
}

// ---------- Groth16 verification (BN254) ----------

fn bytes_lt_mod(bytes: &[u8; 32], modulus: &[u8; 32]) -> bool {
    for i in 0..32 {
        if bytes[i] < modulus[i] {
            return true;
        }
        if bytes[i] > modulus[i] {
            return false;
        }
    }
    false
}

fn is_all_zero(bytes: &[u8]) -> bool {
    let mut acc = 0u8;
    for b in bytes {
        acc |= *b;
    }
    acc == 0
}

fn copy64(src: &[u8], dst: &mut [u8; 64]) {
    let mut i = 0;
    while i < 64 {
        dst[i] = src[i];
        i += 1;
    }
}

fn copy128(src: &[u8], dst: &mut [u8; 128]) {
    let mut i = 0;
    while i < 128 {
        dst[i] = src[i];
        i += 1;
    }
}

fn parse_vk(env: &Env, blob: &BytesN<VK_BYTES>) -> VerifyingKey {
    let arr = blob.to_array();
    let mut alpha_a = [0u8; 64];
    let mut beta_a = [0u8; 128];
    let mut gamma_a = [0u8; 128];
    let mut delta_a = [0u8; 128];
    copy64(&arr[0..64], &mut alpha_a);
    copy128(&arr[64..192], &mut beta_a);
    copy128(&arr[192..320], &mut gamma_a);
    copy128(&arr[320..448], &mut delta_a);
    let mut ic = Vec::new(env);
    for i in 0..4usize {
        let start = 448 + i * 64;
        let mut p = [0u8; 64];
        copy64(&arr[start..start + 64], &mut p);
        ic.push_back(BytesN::from_array(env, &p));
    }
    VerifyingKey {
        alpha: BytesN::from_array(env, &alpha_a),
        beta: BytesN::from_array(env, &beta_a),
        gamma: BytesN::from_array(env, &gamma_a),
        delta: BytesN::from_array(env, &delta_a),
        ic,
    }
}

fn validate_g1(env: &Env, bytes: &BytesN<64>) -> Bn254G1Affine {
    let arr = bytes.to_array();
    assert!(!is_all_zero(&arr), "G1 point is zero/infinity");
    let mut x = [0u8; 32];
    let mut y = [0u8; 32];
    let mut i = 0;
    while i < 32 {
        x[i] = arr[i];
        y[i] = arr[i + 32];
        i += 1;
    }
    assert!(bytes_lt_mod(&x, &BN254_FP_MODULUS_BE), "G1 x not canonical");
    assert!(bytes_lt_mod(&y, &BN254_FP_MODULUS_BE), "G1 y not canonical");
    let pt = Bn254G1Affine::from_bytes(bytes.clone());
    assert!(env.crypto().bn254().g1_is_on_curve(&pt), "G1 point not on curve");
    pt
}

fn validate_g2(bytes: &BytesN<128>) -> Bn254G2Affine {
    let arr = bytes.to_array();
    assert!(!is_all_zero(&arr), "G2 point is zero/infinity");
    for i in 0..4usize {
        let start = i * 32;
        let mut coord = [0u8; 32];
        let mut j = 0;
        while j < 32 {
            coord[j] = arr[start + j];
            j += 1;
        }
        assert!(bytes_lt_mod(&coord, &BN254_FP_MODULUS_BE), "G2 coordinate not canonical");
    }
    // On-curve/subgroup validity is enforced by the host pairing call.
    Bn254G2Affine::from_bytes(bytes.clone())
}

fn validate_vk(env: &Env, vk: &VerifyingKey) {
    assert!(vk.ic.len() == PUBLIC_SIGNALS + 1, "bad verifying key IC length");
    let alpha = validate_g1(env, &vk.alpha);
    let beta = validate_g2(&vk.beta);
    let gamma = validate_g2(&vk.gamma);
    let delta = validate_g2(&vk.delta);
    // Soroban has no BN254 G2 on-curve helper, but the host pairing call
    // deserializes and validates G2 points (on-curve + subgroup) and traps on
    // malformed input. Force that validation at deploy time with a pairing
    // identity: e(-alpha, Q) * e(alpha, Q) = 1 for each Q in the VK.
    let bn = env.crypto().bn254();
    let neg_alpha = -alpha.clone();
    for q in [beta, gamma, delta] {
        let lhs = vec![env, neg_alpha.clone(), alpha.clone()];
        let rhs = vec![env, q.clone(), q];
        assert!(bn.pairing_check(lhs, rhs), "malformed G2 in verifying key");
    }
    for p in vk.ic.iter() {
        let _ = validate_g1(env, &p);
    }
}

fn validate_fr(bytes: &BytesN<32>) -> Bn254Fr {
    let arr = bytes.to_array();
    assert!(bytes_lt_mod(&arr, &BN254_FR_MODULUS_BE), "field element not canonical");
    Bn254Fr::from_bytes(bytes.clone())
}

fn address_hash(env: &Env, player: &Address) -> Bn254Fr {
    let addr_bytes = player.to_string().to_bytes();
    let digest = env.crypto().sha256(&addr_bytes).to_bytes().to_array();
    // Leading zero byte + sha256(address)[0..31] keeps the value a canonical
    // 248-bit field element (< Fr) in the circuit, JS provers and contract.
    let mut h = [0u8; 32];
    let mut i = 0;
    while i < 31 {
        h[i + 1] = digest[i];
        i += 1;
    }
    Bn254Fr::from_bytes(BytesN::from_array(env, &h))
}

fn match_id_field(env: &Env, match_id: u64) -> Bn254Fr {
    let mut b = [0u8; 32];
    let be = match_id.to_be_bytes();
    let mut i = 0;
    while i < 8 {
        b[24 + i] = be[i];
        i += 1;
    }
    Bn254Fr::from_bytes(BytesN::from_array(env, &b))
}

fn parse_proof(env: &Env, proof: &BytesN<PROOF_BYTES>) -> (Bn254G1Affine, Bn254G2Affine, Bn254G1Affine) {
    let arr = proof.to_array();
    let mut a = [0u8; 64];
    let mut b = [0u8; 128];
    let mut c = [0u8; 64];
    copy64(&arr[0..64], &mut a);
    copy128(&arr[64..192], &mut b);
    copy64(&arr[192..256], &mut c);
    let a_pt = validate_g1(env, &BytesN::from_array(env, &a));
    let b_pt = validate_g2(&BytesN::from_array(env, &b));
    let c_pt = validate_g1(env, &BytesN::from_array(env, &c));
    (a_pt, b_pt, c_pt)
}

fn verify_groth16(
    env: &Env,
    vk: &VerifyingKey,
    root: &BytesN<32>,
    match_id: u64,
    player: &Address,
    proof: &BytesN<PROOF_BYTES>,
) -> bool {
    let root_fr = validate_fr(root);
    let match_fr = match_id_field(env, match_id);
    let addr_fr = address_hash(env, player);
    let (a, b, c) = parse_proof(env, proof);

    let alpha = Bn254G1Affine::from_bytes(vk.alpha.clone());
    let beta = Bn254G2Affine::from_bytes(vk.beta.clone());
    let gamma = Bn254G2Affine::from_bytes(vk.gamma.clone());
    let delta = Bn254G2Affine::from_bytes(vk.delta.clone());

    let bn = env.crypto().bn254();
    let mut vk_x = Bn254G1Affine::from_bytes(vk.ic.get(0).unwrap());
    let signals = [&root_fr, &match_fr, &addr_fr];
    for (i, signal) in signals.iter().enumerate() {
        let ic_pt = Bn254G1Affine::from_bytes(vk.ic.get((i + 1) as u32).unwrap());
        let term = bn.g1_mul(&ic_pt, signal);
        vk_x = bn.g1_add(&vk_x, &term);
    }

    let neg_a = -a;
    let lhs = vec![env, neg_a, alpha, vk_x, c];
    let rhs = vec![env, b, beta, gamma, delta];
    bn.pairing_check(lhs, rhs)
}

// ---------- Poseidon Merkle opening ----------

fn poseidon_root_from_leaf(
    env: &Env,
    result: u32,
    salt: &BytesN<32>,
    index: u32,
    path: &Bytes,
) -> BytesN<32> {
    let salt_arr = salt.to_array();
    assert!(bytes_lt_mod(&salt_arr, &BN254_FR_MODULUS_BE), "salt not canonical");
    let mut salt_bytes = Bytes::from_slice(env, &salt_arr);
    let salt_u = soroban_sdk::U256::from_be_bytes(env, &salt_bytes);
    let bit_u = soroban_sdk::U256::from_u32(env, result);
    let mut node = poseidon::hash2(env, &bit_u, &salt_u);

    let mut idx = index;
    for level in 0..DEPTH {
        let start = level * 32;
        let mut sib_arr = [0u8; 32];
        for j in 0..32u32 {
            sib_arr[j as usize] = path.get(start + j).expect("bad merkle path");
        }
        assert!(bytes_lt_mod(&sib_arr, &BN254_FR_MODULUS_BE), "path element not canonical");
        salt_bytes = Bytes::from_slice(env, &sib_arr);
        let sib = soroban_sdk::U256::from_be_bytes(env, &salt_bytes);
        node = if idx & 1 == 0 {
            poseidon::hash2(env, &node, &sib)
        } else {
            poseidon::hash2(env, &sib, &node)
        };
        idx >>= 1;
    }
    let out = node.to_be_bytes();
    let mut root_arr = [0u8; 32];
    out.copy_into_slice(&mut root_arr);
    BytesN::from_array(env, &root_arr)
}
