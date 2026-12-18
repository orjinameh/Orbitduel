import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}





export interface Move {
  attacker: string;
  defender: string;
  result: u32;
  x: u32;
  y: u32;
}

export type Phase = {tag: "Open", values: void} | {tag: "Committing", values: void} | {tag: "Playing", values: void} | {tag: "Reveal", values: void} | {tag: "Finished", values: void} | {tag: "Cancelled", values: void};


export interface MatchState {
  asset: string;
  commitment_a: Option<Buffer>;
  commitment_b: Option<Buffer>;
  deadline: u64;
  fired_on_a: u64;
  fired_on_b: u64;
  has_pending: boolean;
  hits_on_a: u32;
  hits_on_b: u32;
  id: u64;
  moves: Array<Move>;
  pending_attacker: string;
  pending_winner: Option<string>;
  pending_x: u32;
  pending_y: u32;
  phase: Phase;
  player_a: string;
  player_b: Option<string>;
  revealed_a: boolean;
  revealed_b: boolean;
  stake: i128;
  timeout: u64;
  turn: string;
  winner: Option<string>;
}

export interface Client {
  /**
   * Construct and simulate a fire transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  fire: ({attacker, match_id, x, y}: {attacker: string, match_id: u64, x: u32, y: u32}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a reveal transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Reveal full board (36 bytes of 0/1) and 64 salts (2048 bytes).
   * Returns true if valid; false if the reveal was invalid and the player
   * forfeited the pot immediately to the opponent.
   */
  reveal: ({player, match_id, board, salts}: {player: string, match_id: u64, board: Buffer, salts: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<boolean>>

  /**
   * Construct and simulate a respond transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Defender opens the committed leaf for the pending shot.
   * PANICS on any mismatch (wrong root, wrong bit, bad path/length, wrong actor).
   */
  respond: ({defender, match_id, result, salt, merkle_path}: {defender: string, match_id: u64, result: u32, salt: Buffer, merkle_path: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a get_match transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_match: ({match_id}: {match_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<MatchState>>

  /**
   * Construct and simulate a get_moves transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_moves: ({match_id}: {match_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Array<Move>>>

  /**
   * Construct and simulate a join_match transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  join_match: ({player, match_id}: {player: string, match_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a commit_board transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  commit_board: ({player, match_id, commitment}: {player: string, match_id: u64, commitment: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a create_match transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  create_match: ({creator, asset, stake, timeout}: {creator: string, asset: string, stake: i128, timeout: u64}, options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a claim_timeout transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Opponent claims a timeout win when `inactive` failed to perform the
   * required action (commit / fire / respond / reveal) before the deadline.
   */
  claim_timeout: ({caller, match_id, inactive}: {caller: string, match_id: u64, inactive: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a cancel_unjoined transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  cancel_unjoined: ({creator, match_id}: {creator: string, match_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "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",
        "AAAAAAAAAAAAAAAMY3JlYXRlX21hdGNoAAAABAAAAAAAAAAHY3JlYXRvcgAAAAATAAAAAAAAAAVhc3NldAAAAAAAABMAAAAAAAAABXN0YWtlAAAAAAAACwAAAAAAAAAHdGltZW91dAAAAAAGAAAAAQAAAAY=",
        "AAAAAAAAAItPcHBvbmVudCBjbGFpbXMgYSB0aW1lb3V0IHdpbiB3aGVuIGBpbmFjdGl2ZWAgZmFpbGVkIHRvIHBlcmZvcm0gdGhlCnJlcXVpcmVkIGFjdGlvbiAoY29tbWl0IC8gZmlyZSAvIHJlc3BvbmQgLyByZXZlYWwpIGJlZm9yZSB0aGUgZGVhZGxpbmUuAAAAAA1jbGFpbV90aW1lb3V0AAAAAAAAAwAAAAAAAAAGY2FsbGVyAAAAAAATAAAAAAAAAAhtYXRjaF9pZAAAAAYAAAAAAAAACGluYWN0aXZlAAAAEwAAAAA=",
        "AAAAAAAAAAAAAAAPY2FuY2VsX3Vuam9pbmVkAAAAAAIAAAAAAAAAB2NyZWF0b3IAAAAAEwAAAAAAAAAIbWF0Y2hfaWQAAAAGAAAAAA==" ]),
      options
    )
  }
  public readonly fromJSON = {
    fire: this.txFromJSON<null>,
        reveal: this.txFromJSON<boolean>,
        respond: this.txFromJSON<null>,
        get_match: this.txFromJSON<MatchState>,
        get_moves: this.txFromJSON<Array<Move>>,
        join_match: this.txFromJSON<null>,
        commit_board: this.txFromJSON<null>,
        create_match: this.txFromJSON<u64>,
        claim_timeout: this.txFromJSON<null>,
        cancel_unjoined: this.txFromJSON<null>
  }
}