#![no_std]

use soroban_sdk::{
    BytesN, Env, Vec, contract, contractimpl,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
};

#[contract]
pub struct FleetVerifier;

fn verify(
    env: &Env,
    alpha: Bn254G1Affine,
    beta: Bn254G2Affine,
    gamma: Bn254G2Affine,
    delta: Bn254G2Affine,
    ic: Vec<Bn254G1Affine>,
    a: Bn254G1Affine,
    b: Bn254G2Affine,
    c: Bn254G1Affine,
    public_inputs: Vec<Bn254Fr>,
) -> bool {
    if public_inputs.len() + 1 != ic.len() {
        return false;
    }
    let bn = env.crypto().bn254();
    let mut vk_x = ic.get(0).unwrap();
    for (signal, point) in public_inputs.iter().zip(ic.iter().skip(1)) {
        let term = bn.g1_mul(&point, &signal);
        vk_x = bn.g1_add(&vk_x, &term);
    }
    let neg_a = -a;
    let lhs = soroban_sdk::vec![env, neg_a, alpha, vk_x, c];
    let rhs = soroban_sdk::vec![env, b, beta, gamma, delta];
    bn.pairing_check(lhs, rhs)
}

#[contractimpl]
impl FleetVerifier {
    /// Raw-bytes interface (easy to pass from CLI / any contract):
    /// G1 = 64 bytes (x||y), G2 = 128 bytes (x1||x0||y1||y0),
    /// Fr = 32-byte big-endian scalar.
    #[allow(clippy::too_many_arguments)]
    pub fn verify_proof(
        env: Env,
        alpha: BytesN<64>,
        beta: BytesN<128>,
        gamma: BytesN<128>,
        delta: BytesN<128>,
        ic: Vec<BytesN<64>>,
        a: BytesN<64>,
        b: BytesN<128>,
        c: BytesN<64>,
        public_inputs: Vec<BytesN<32>>,
    ) -> bool {
        let alpha = Bn254G1Affine::from_bytes(alpha);
        let beta = Bn254G2Affine::from_bytes(beta);
        let gamma = Bn254G2Affine::from_bytes(gamma);
        let delta = Bn254G2Affine::from_bytes(delta);
        let mut ic_pts = Vec::new(&env);
        for p in ic.iter() {
            ic_pts.push_back(Bn254G1Affine::from_bytes(p));
        }
        let a = Bn254G1Affine::from_bytes(a);
        let b = Bn254G2Affine::from_bytes(b);
        let c = Bn254G1Affine::from_bytes(c);
        let mut sigs = Vec::new(&env);
        for s in public_inputs.iter() {
            sigs.push_back(Bn254Fr::from_bytes(s));
        }
        verify(&env, alpha, beta, gamma, delta, ic_pts, a, b, c, sigs)
    }

    /// Same check, but panics on an invalid proof so a tampered proof makes the
    /// Soroban transaction fail.
    #[allow(clippy::too_many_arguments)]
    pub fn verify_or_panic(
        env: Env,
        alpha: BytesN<64>,
        beta: BytesN<128>,
        gamma: BytesN<128>,
        delta: BytesN<128>,
        ic: Vec<BytesN<64>>,
        a: BytesN<64>,
        b: BytesN<128>,
        c: BytesN<64>,
        public_inputs: Vec<BytesN<32>>,
    ) -> bool {
        let ok = Self::verify_proof(
            env.clone(),
            alpha,
            beta,
            gamma,
            delta,
            ic,
            a,
            b,
            c,
            public_inputs,
        );
        assert!(ok, "invalid Groth16 proof");
        true
    }
}
