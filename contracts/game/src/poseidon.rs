//! Poseidon(2) on BN254 using Soroban's native host permutation.
//!
//! Parameters and constants match circomlib's `Poseidon(2)` circuit
//! (circomlibjs 0.1.7 `poseidon_constants.js`, BN254, t=3, d=5,
//! rounds_f=8, rounds_p=57). The raw host permutation takes the full MDS
//! matrix and all round constants; it does not bundle circomlib parameters.

use soroban_sdk::{Env, Symbol, U256, Vec};

use crate::poseidon_constants as pc;

fn u256(env: &Env, c: [u64; 4]) -> U256 {
    U256::from_parts(env, c[0], c[1], c[2], c[3])
}

fn mds(env: &Env) -> Vec<Vec<U256>> {
    let mut rows = Vec::new(env);
    for r in 0..3 {
        let mut row = Vec::new(env);
        for c in 0..3 {
            row.push_back(u256(env, pc::MDS[r * 3 + c]));
        }
        rows.push_back(row);
    }
    rows
}

fn round_constants(env: &Env) -> Vec<Vec<U256>> {
    let rounds = pc::ROUNDS_F + pc::ROUNDS_P;
    let mut out = Vec::new(env);
    for r in 0..rounds {
        let mut row = Vec::new(env);
        for c in 0..pc::T {
            row.push_back(u256(env, pc::ROUND_CONSTANTS[(r * pc::T + c) as usize]));
        }
        out.push_back(row);
    }
    out
}

/// Poseidon permutation over a 3-element state using circomlib BN254 params.
pub fn permutation(env: &Env, input: &Vec<U256>) -> Vec<U256> {
    env.crypto_hazmat().poseidon_permutation(
        input,
        Symbol::new(env, "BN254"),
        pc::T,
        pc::D,
        pc::ROUNDS_F,
        pc::ROUNDS_P,
        &mds(env),
        &round_constants(env),
    )
}

/// Standard circomlib Poseidon(2): state = [0, a, b], output = first lane.
pub fn hash2(env: &Env, a: &U256, b: &U256) -> U256 {
    let mut input = Vec::new(env);
    input.push_back(U256::from_u32(env, 0));
    input.push_back(a.clone());
    input.push_back(b.clone());
    permutation(env, &input).get(0).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    // Gate 1a: shared vectors generated from the circomlib Poseidon(2) circuit
    // and cross-checked against circomlibjs 0.1.7 (see shared/poseidon_vectors.json).
    const VECTORS_JSON: &str = include_str!("../../../shared/poseidon_vectors.json");

    fn parse_decimal(env: &Env, s: &str) -> U256 {
        let mut limbs = [0u64; 4]; // little-endian
        for b in s.bytes() {
            assert!(b.is_ascii_digit());
            let mut carry = (b - b'0') as u128;
            for limb in limbs.iter_mut() {
                let v = (*limb as u128) * 10 + carry;
                *limb = v as u64;
                carry = v >> 64;
            }
            assert_eq!(carry, 0, "decimal value overflows 256 bits");
        }
        U256::from_parts(env, limbs[3], limbs[2], limbs[1], limbs[0])
    }

    #[test]
    fn soroban_poseidon_matches_circomlib_vectors() {
        let env = Env::default();
        let mut rest = VECTORS_JSON;
        let mut count = 0u32;
        while let Some(pos) = rest.find("\"inputs\": [") {
            rest = &rest[pos + "\"inputs\": [".len()..];
            let end = rest.find(']').expect("inputs close");
            let inputs = &rest[..end];
            let mut vals = inputs.split(',');
            let a_s = vals.next().unwrap().trim().trim_matches('"');
            let b_s = vals.next().unwrap().trim().trim_matches('"');
            rest = &rest[end..];
            let out_pos = rest.find("\"output\": \"").expect("output key");
            rest = &rest[out_pos + "\"output\": \"".len()..];
            let out_end = rest.find('"').expect("output close");
            let expected_s = &rest[..out_end];
            rest = &rest[out_end..];

            let a = parse_decimal(&env, a_s);
            let b = parse_decimal(&env, b_s);
            let expected = parse_decimal(&env, expected_s);
            let got = hash2(&env, &a, &b);
            assert!(got == expected, "Poseidon mismatch for ({}, {})", a_s, b_s);
            count += 1;
        }
        assert_eq!(count, 6, "expected 6 shared vectors");
    }
}
