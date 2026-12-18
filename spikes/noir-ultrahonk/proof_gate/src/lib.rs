#![no_std]
//! Orbit Duel — Spike A proof gate.
//!
//! Minimal Soroban contract that wires the audited Nethermind/Noir UltraHonk
//! verifier into a single testnet-callable entry point. It stores the
//! verification key once at deploy time (immutable) and exposes:
//!   - `verify`: reverts with an error when a proof is invalid
//!   - `is_valid`: returns true/false (so a rejected proof still lands as a tx)
//!
//! NOTE: the verifier crate verifies the **non-ZK** UltraKeccak flavor. It does
//! not hide the witness. See REAL_VS_MOCKED.md.
use soroban_sdk::{contract, contracterror, contractimpl, symbol_short, Bytes, Env, Symbol};
use ultrahonk_soroban_verifier::{UltraHonkVerifier, VkLoadError, PROOF_BYTES};

#[contract]
pub struct ProofGate;

#[contracterror]
#[repr(u32)]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    VkInvalidLength = 1,
    VkInvalidParameters = 2,
    ProofParseError = 3,
    VerificationFailed = 4,
    VkNotSet = 5,
    AlreadyInitialized = 6,
    VkInvalidPoint = 7,
}

#[contractimpl]
impl ProofGate {
    fn key_vk() -> Symbol {
        symbol_short!("vk")
    }

    fn map_vk_error(e: VkLoadError) -> Error {
        match e {
            VkLoadError::WrongLength => Error::VkInvalidLength,
            VkLoadError::InvalidParameters => Error::VkInvalidParameters,
            VkLoadError::InvalidPoint => Error::VkInvalidPoint,
        }
    }

    pub fn __constructor(env: Env, vk_bytes: Bytes) -> Result<(), Error> {
        if env.storage().instance().has(&Self::key_vk()) {
            return Err(Error::AlreadyInitialized);
        }
        let _ = UltraHonkVerifier::new(&env, &vk_bytes).map_err(Self::map_vk_error)?;
        env.storage().instance().set(&Self::key_vk(), &vk_bytes);
        Ok(())
    }

    pub fn vk_bytes(env: Env) -> Result<Bytes, Error> {
        env.storage()
            .instance()
            .get(&Self::key_vk())
            .ok_or(Error::VkNotSet)
    }

    fn check(env: &Env, public_inputs: &Bytes, proof: &Bytes) -> Result<(), Error> {
        if proof.len() as usize != PROOF_BYTES {
            return Err(Error::ProofParseError);
        }
        let vk_bytes: Bytes = env
            .storage()
            .instance()
            .get(&Self::key_vk())
            .ok_or(Error::VkNotSet)?;
        let verifier =
            UltraHonkVerifier::new(env, &vk_bytes).map_err(Self::map_vk_error)?;
        verifier
            .verify(proof, public_inputs)
            .map_err(|_| Error::VerificationFailed)
    }

    /// Reverts when the proof is invalid.
    pub fn verify(env: Env, public_inputs: Bytes, proof: Bytes) -> Result<(), Error> {
        Self::check(&env, &public_inputs, &proof)
    }

    /// Returns true iff the proof is valid for the VK stored at deploy time.
    /// A tampered proof returns false instead of reverting, so the rejection
    /// can be recorded in a successful testnet transaction.
    pub fn is_valid(env: Env, public_inputs: Bytes, proof: Bytes) -> bool {
        Self::check(&env, &public_inputs, &proof).is_ok()
    }
}
