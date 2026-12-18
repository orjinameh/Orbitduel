extern crate std;

use super::*;
use crate::test_fixtures as fx;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::token::{Client as TokenClient, StellarAssetClient};
use soroban_sdk::xdr;
use soroban_sdk::{Address, Bytes, BytesN, Env};
use std::rc::Rc;
use std::vec::Vec;

const STAKE: i128 = 100;

fn hex_val(c: u8) -> u8 {
    match c {
        b'0'..=b'9' => c - b'0',
        b'a'..=b'f' => c - b'a' + 10,
        b'A'..=b'F' => c - b'A' + 10,
        _ => panic!("bad hex"),
    }
}

fn decode_hex(s: &str) -> Vec<u8> {
    let bytes = s.as_bytes();
    assert!(bytes.len() % 2 == 0, "odd hex length");
    let mut out = Vec::with_capacity(bytes.len() / 2);
    let mut i = 0;
    while i < bytes.len() {
        out.push((hex_val(bytes[i]) << 4) | hex_val(bytes[i + 1]));
        i += 2;
    }
    out
}

fn bytes_n<const N: usize>(env: &Env, hex: &str) -> BytesN<N> {
    let v = decode_hex(hex);
    assert_eq!(v.len(), N, "hex length mismatch");
    let mut arr = [0u8; N];
    arr.copy_from_slice(&v);
    BytesN::from_array(env, &arr)
}

fn bytes(env: &Env, hex: &str) -> Bytes {
    Bytes::from_slice(env, &decode_hex(hex))
}

fn ensure_account(env: &Env, address: &Address) {
    let account_id = match xdr::ScAddress::from(address) {
        xdr::ScAddress::Account(id) => id,
        _ => panic!("not an account address"),
    };
    let key = xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
        account_id: account_id.clone(),
    });
    let entry = xdr::LedgerEntry {
        data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id,
            balance: 0,
            flags: 0,
            home_domain: Default::default(),
            inflation_dest: None,
            num_sub_entries: 0,
            seq_num: xdr::SequenceNumber(0),
            thresholds: xdr::Thresholds([1; 4]),
            signers: xdr::VecM::default(),
            ext: xdr::AccountEntryExt::V0,
        }),
        last_modified_ledger_seq: 0,
        ext: xdr::LedgerEntryExt::V0,
    };
    env.host()
        .add_ledger_entry(&Rc::new(key), &Rc::new(entry), None)
        .unwrap();
}

fn setup<'a>(env: &'a Env) -> (GameContractClient<'a>, Address, Address, Address, Address) {
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000);
    let p1 = Address::from_str(env, fx::ADDRESS_A);
    let p2 = Address::from_str(env, fx::ADDRESS_B);
    ensure_account(env, &p1);
    ensure_account(env, &p2);
    let admin = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let asset = sac.address();
    let token_admin = StellarAssetClient::new(env, &asset);
    token_admin.trust(&p1);
    token_admin.trust(&p2);
    token_admin.mint(&p1, &(STAKE * 10));
    token_admin.mint(&p2, &(STAKE * 10));
    let vk = bytes_n::<704>(env, fx::VK_HEX);
    let contract_id = env.register(GameContract, (vk,));
    let client = GameContractClient::new(env, &contract_id);
    (client, asset, p1, p2, contract_id)
}

fn bal(env: &Env, asset: &Address, who: &Address) -> i128 {
    TokenClient::new(env, asset).balance(who)
}

fn root(env: &Env, hex: &str) -> BytesN<32> {
    bytes_n::<32>(env, hex)
}

fn proof(env: &Env, hex: &str) -> BytesN<256> {
    bytes_n::<256>(env, hex)
}

fn start_committed<'a>(
    env: &'a Env,
    client: &GameContractClient<'a>,
    asset: &Address,
    p1: &Address,
    p2: &Address,
) -> u64 {
    let id = client.create_match(p1, asset, &STAKE, &60);
    client.join_match(p2, &id);
    client.commit_board(p1, &id, &root(env, fx::ROOT_A_HEX), &proof(env, fx::PROOF_A0_HEX));
    client.commit_board(p2, &id, &root(env, fx::ROOT_B_HEX), &proof(env, fx::PROOF_B0_HEX));
    id
}

fn opening(env: &Env, board: &str, idx: usize) -> (u32, BytesN<32>, Bytes) {
    let table = if board == "A" { fx::OPENINGS_A } else { fx::OPENINGS_B };
    let cells = if board == "A" { fx::CELLS_A } else { fx::CELLS_B };
    let (salt_hex, path_hex) = table[idx];
    (
        cells[idx],
        bytes_n::<32>(env, salt_hex),
        bytes(env, path_hex),
    )
}

fn open_and_respond(
    env: &Env,
    client: &GameContractClient<'_>,
    defender: &Address,
    board: &str,
    id: u64,
    x: u32,
    y: u32,
) {
    let idx = (y * 6 + x) as usize;
    let (result, salt, path) = opening(env, board, idx);
    client.respond(defender, &id, &result, &salt, &path);
}

fn play_p1_wins(env: &Env, client: &GameContractClient<'_>, p1: &Address, p2: &Address, id: u64) {
    let hit_cells = [5u32, 11, 17, 18, 19, 26, 32]; // p2 legal board cells
    let water_cells = [3u32, 4, 5, 6, 7, 8]; // water on p1 board
    for k in 0..7usize {
        let hc = hit_cells[k];
        client.fire(p1, &id, &(hc % 6), &(hc / 6));
        open_and_respond(env, client, p2, "B", id, hc % 6, hc / 6);
        if k < 6 {
            let wc = water_cells[k];
            client.fire(p2, &id, &(wc % 6), &(wc / 6));
            open_and_respond(env, client, p1, "A", id, wc % 6, wc / 6);
        }
    }
}

// ---------- Gate 2: commit proof enforcement ----------

#[test]
fn happy_path_proves_commits_and_settles_at_seven_hits() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    let m = client.get_match(&id);
    assert!(m.phase == Phase::Playing);
    assert_eq!(m.commitment_a, Some(root(&env, fx::ROOT_A_HEX)));
    assert_eq!(m.commitment_b, Some(root(&env, fx::ROOT_B_HEX)));

    play_p1_wins(&env, &client, &p1, &p2, id);
    let m = client.get_match(&id);
    assert!(m.phase == Phase::Finished);
    assert_eq!(m.hits_on_b, 7);
    assert_eq!(m.winner, Some(p1.clone()));
    assert_eq!(bal(&env, &asset, &p1), STAKE * 11);
    assert_eq!(bal(&env, &asset, &p2), STAKE * 9);
    assert_eq!(m.moves.len(), 13);
}

#[test]
fn bad_proof_rejected() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id);
    let mut bad = decode_hex(fx::PROOF_A0_HEX);
    // Flip a byte in proof A (G1 point becomes off-curve or invalid pairing).
    bad[10] ^= 0x01;
    let mut arr = [0u8; 256];
    arr.copy_from_slice(&bad);
    let res = client.try_commit_board(
        &p1,
        &id,
        &root(&env, fx::ROOT_A_HEX),
        &BytesN::from_array(&env, &arr),
    );
    assert!(res.is_err(), "tampered proof must be rejected");
    assert!(client.get_match(&id).commitment_a.is_none());
}

#[test]
fn replay_same_proof_second_match_rejected() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id1 = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id1);
    client.commit_board(&p1, &id1, &root(&env, fx::ROOT_A_HEX), &proof(&env, fx::PROOF_A0_HEX));

    // A second match has id 1; reusing the proof bound to match 0 must fail.
    let id2 = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id2);
    assert_eq!(id2, 1);
    let res = client.try_commit_board(
        &p1,
        &id2,
        &root(&env, fx::ROOT_A_HEX),
        &proof(&env, fx::PROOF_A0_HEX),
    );
    assert!(res.is_err(), "replayed proof from another match must be rejected");
    assert!(client.get_match(&id2).commitment_a.is_none());
}

#[test]
fn replay_commit_same_match_rejected() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id);
    client.commit_board(&p1, &id, &root(&env, fx::ROOT_A_HEX), &proof(&env, fx::PROOF_A0_HEX));
    let res = client.try_commit_board(
        &p1,
        &id,
        &root(&env, fx::ROOT_A_HEX),
        &proof(&env, fx::PROOF_A0_HEX),
    );
    assert!(res.is_err(), "second commit in same match must be rejected");
}

#[test]
fn wrong_match_proof_rejected() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60); // match id 0
    client.join_match(&p2, &id);
    // PROOF_A1 is a valid proof bound to match id 1.
    let res = client.try_commit_board(
        &p1,
        &id,
        &root(&env, fx::ROOT_A_HEX),
        &proof(&env, fx::PROOF_A1_HEX),
    );
    assert!(res.is_err(), "wrong-match proof must be rejected");
    assert!(client.get_match(&id).commitment_a.is_none());
}

#[test]
fn wrong_player_proof_rejected() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id);
    // Proof for player B's address cannot be used by player A.
    let res = client.try_commit_board(
        &p1,
        &id,
        &root(&env, fx::ROOT_B_HEX),
        &proof(&env, fx::PROOF_B0_HEX),
    );
    assert!(res.is_err(), "wrong-player proof must be rejected");
    assert!(client.get_match(&id).commitment_a.is_none());
}

#[test]
fn tampered_root_rejected() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id);
    let mut r = root(&env, fx::ROOT_A_HEX).to_array();
    r[31] ^= 0x01;
    let bad_root = BytesN::from_array(&env, &r);
    let res = client.try_commit_board(
        &p1,
        &id,
        &bad_root,
        &proof(&env, fx::PROOF_A0_HEX),
    );
    assert!(res.is_err(), "tampered root must be rejected");
    assert!(client.get_match(&id).commitment_a.is_none());
}

#[test]
fn duplicate_root_rejected() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id);
    client.commit_board(&p1, &id, &root(&env, fx::ROOT_A_HEX), &proof(&env, fx::PROOF_A0_HEX));
    // Player B has a valid proof for the same root (same fleet/salts).
    let res = client.try_commit_board(
        &p2,
        &id,
        &root(&env, fx::ROOT_A_HEX),
        &proof(&env, fx::PROOF_B0_DUP_HEX),
    );
    assert!(res.is_err(), "duplicate commitment root must be rejected");
    assert!(client.get_match(&id).commitment_b.is_none());
}

#[test]
fn all_zero_and_malformed_proofs_rejected() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id);
    let r = root(&env, fx::ROOT_A_HEX);

    // All-zero proof (zero/infinity points).
    let zero = BytesN::from_array(&env, &[0u8; 256]);
    assert!(client.try_commit_board(&p1, &id, &r, &zero).is_err());

    // Valid proof with zeroed B (G2 infinity).
    let mut bad_b = decode_hex(fx::PROOF_A0_HEX);
    for b in bad_b.iter_mut().take(192).skip(64) {
        *b = 0;
    }
    let mut arr = [0u8; 256];
    arr.copy_from_slice(&bad_b);
    assert!(client
        .try_commit_board(&p1, &id, &r, &BytesN::from_array(&env, &arr))
        .is_err());

    // Non-canonical field coordinate in proof A (>= Fp modulus).
    let mut noncanon = decode_hex(fx::PROOF_A0_HEX);
    for b in noncanon.iter_mut().take(32) {
        *b = 0xff;
    }
    arr.copy_from_slice(&noncanon);
    assert!(client
        .try_commit_board(&p1, &id, &r, &BytesN::from_array(&env, &arr))
        .is_err());

    assert!(client.get_match(&id).commitment_a.is_none());
}

#[test]
fn verifying_key_is_pinned_at_construction_and_cannot_be_overridden() {
    let env = Env::default();
    let (client, asset, p1, p2, contract_id) = setup(&env);
    // A second contract deployed with a different (zero) VK fails construction.
    let zero_vk = BytesN::from_array(&env, &[0u8; 704]);
    let deploy_res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(GameContract, (zero_vk.clone(),));
    }));
    assert!(deploy_res.is_err(), "all-zero verifying key must be rejected");

    // Pinned key remains unchanged before/after a valid commit, and a valid
    // proof is verified against it (not any caller-supplied key).
    let before: VerifyingKey = env.as_contract(&contract_id, || {
        env.storage().instance().get(&DataKey::VerifyingKey).unwrap()
    });
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id);
    client.commit_board(&p1, &id, &root(&env, fx::ROOT_A_HEX), &proof(&env, fx::PROOF_A0_HEX));
    let after: VerifyingKey = env.as_contract(&contract_id, || {
        env.storage().instance().get(&DataKey::VerifyingKey).unwrap()
    });
    assert_eq!(before, after);
    // commit_board has no verifying-key parameter; the only setter is the
    // constructor. Passing a different key is impossible at the ABI level.
    assert_eq!(before.ic.len(), 4);
}

#[test]
fn malformed_g1_g2_in_verifying_key_rejected() {
    let env = Env::default();
    let base = decode_hex(fx::VK_HEX);

    // Off-curve alpha (x=1,y=1 is not on BN254 y^2 = x^3 + 3).
    let mut off_curve = base.clone();
    for b in off_curve.iter_mut().take(64) {
        *b = 0;
    }
    off_curve[31] = 1;
    off_curve[63] = 1;
    let mut vk_arr = [0u8; 704];
    vk_arr.copy_from_slice(&off_curve);
    let vk = BytesN::from_array(&env, &vk_arr);
    let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(GameContract, (vk.clone(),));
    }));
    assert!(res.is_err(), "off-curve G1 in VK must be rejected");

    // Non-canonical alpha coordinate.
    let mut noncanon = base.clone();
    for b in noncanon.iter_mut().take(32) {
        *b = 0xff;
    }
    vk_arr.copy_from_slice(&noncanon);
    let vk = BytesN::from_array(&env, &vk_arr);
    let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(GameContract, (vk.clone(),));
    }));
    assert!(res.is_err(), "non-canonical G1 in VK must be rejected");

    // Malformed G2 beta (flip one bit in a coordinate).
    let mut bad_g2 = base.clone();
    bad_g2[64 + 5] ^= 0x01;
    vk_arr.copy_from_slice(&bad_g2);
    let vk = BytesN::from_array(&env, &vk_arr);
    let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(GameContract, (vk.clone(),));
    }));
    assert!(res.is_err(), "malformed G2 in VK must be rejected");
}

// ---------- Poseidon openings ----------

#[test]
fn respond_accepts_valid_poseidon_openings() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &5, &0);
    let (result, salt, path) = opening(&env, "B", 5);
    assert_eq!(result, 1);
    client.respond(&p2, &id, &result, &salt, &path);
    let m = client.get_match(&id);
    assert_eq!(m.moves.len(), 1);
    assert_eq!(m.moves.get(0).unwrap().result, 1);
    assert!(!m.has_pending);
}

#[test]
#[should_panic(expected = "merkle opening mismatch")]
fn respond_wrong_salt_panics() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &5, &0);
    let (result, salt, path) = opening(&env, "B", 5);
    let mut bad_salt = [0u8; 32];
    salt.copy_into_slice(&mut bad_salt);
    bad_salt[31] ^= 0x01;
    client.respond(
        &p2,
        &id,
        &result,
        &BytesN::from_array(&env, &bad_salt),
        &path,
    );
}

#[test]
#[should_panic(expected = "merkle opening mismatch")]
fn respond_wrong_bit_panics() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &5, &0);
    let (_, salt, path) = opening(&env, "B", 5);
    client.respond(&p2, &id, &0, &salt, &path);
}

#[test]
#[should_panic(expected = "merkle opening mismatch")]
fn respond_tampered_path_panics() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &5, &0);
    let (result, salt, _path) = opening(&env, "B", 5);
    let mut p = decode_hex(&fx::OPENINGS_B[5].1);
    // Flip the low bit of the first canonical field element (keeps it < Fr).
    p[31] ^= 0x01;
    client.respond(&p2, &id, &result, &salt, &Bytes::from_slice(&env, &p));
}

#[test]
#[should_panic(expected = "bad merkle path length")]
fn respond_bad_path_length_panics() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &5, &0);
    let (result, salt, _path) = opening(&env, "B", 5);
    let mut p = decode_hex(&fx::OPENINGS_B[5].1);
    p.truncate(191);
    client.respond(&p2, &id, &result, &salt, &Bytes::from_slice(&env, &p));
}

#[test]
#[should_panic(expected = "not the defender")]
fn respond_by_attacker_panics() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &5, &0);
    let (result, salt, path) = opening(&env, "B", 5);
    client.respond(&p1, &id, &result, &salt, &path);
}

// ---------- turn / timeout / escrow rules ----------

#[test]
#[should_panic(expected = "not your turn")]
fn fire_out_of_turn_panics() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p2, &id, &0, &0);
}

#[test]
#[should_panic(expected = "shot out of bounds")]
fn fire_out_of_bounds_panics() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &6, &0);
}

#[test]
#[should_panic(expected = "cell already fired")]
fn fire_duplicate_cell_panics() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &5, &0);
    open_and_respond(&env, &client, &p2, "B", id, 5, 0);
    client.fire(&p2, &id, &3, &0);
    open_and_respond(&env, &client, &p1, "A", id, 3, 0);
    client.fire(&p1, &id, &5, &0);
}

#[test]
fn missing_commit_timeout_forfeits_pot() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id);
    let deadline = client.get_match(&id).deadline;
    env.ledger().set_timestamp(deadline + 1);
    client.claim_timeout(&p1, &id, &p2);
    assert_eq!(client.get_match(&id).winner, Some(p1.clone()));
    assert_eq!(bal(&env, &asset, &p1), STAKE * 11);
}

#[test]
fn missing_respond_timeout_forfeits_pot() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &5, &0);
    let deadline = client.get_match(&id).deadline;
    env.ledger().set_timestamp(deadline + 1);
    client.claim_timeout(&p1, &id, &p2);
    assert_eq!(client.get_match(&id).winner, Some(p1.clone()));
    assert_eq!(bal(&env, &asset, &p1), STAKE * 11);
}

#[test]
fn missing_fire_timeout_forfeits_pot() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    client.fire(&p1, &id, &5, &0);
    open_and_respond(&env, &client, &p2, "B", id, 5, 0);
    let deadline = client.get_match(&id).deadline;
    env.ledger().set_timestamp(deadline + 1);
    client.claim_timeout(&p1, &id, &p2);
    assert_eq!(client.get_match(&id).winner, Some(p1.clone()));
}

#[test]
#[should_panic(expected = "timeout not reached")]
fn early_timeout_claim_panics() {
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    client.join_match(&p2, &id);
    client.claim_timeout(&p1, &id, &p2);
}

#[test]
fn cancel_unjoined_refunds_creator() {
    let env = Env::default();
    let (client, asset, p1, _p2, _) = setup(&env);
    let id = client.create_match(&p1, &asset, &STAKE, &60);
    assert_eq!(bal(&env, &asset, &p1), STAKE * 9);
    client.cancel_unjoined(&p1, &id);
    assert_eq!(bal(&env, &asset, &p1), STAKE * 10);
    assert!(client.get_match(&id).phase == Phase::Cancelled);
}

#[test]
fn reveal_removed_and_board_never_revealed() {
    // Compile-time/API check: MatchState has no revealed flags or pending
    // winner, and Phase has no Reveal variant. This test also verifies the
    // match settles directly from Playing to Finished at 7 hits.
    let env = Env::default();
    let (client, asset, p1, p2, _) = setup(&env);
    let id = start_committed(&env, &client, &asset, &p1, &p2);
    play_p1_wins(&env, &client, &p1, &p2, id);
    let m = client.get_match(&id);
    assert!(m.phase == Phase::Finished);
    assert!(m.winner == Some(p1));
}
