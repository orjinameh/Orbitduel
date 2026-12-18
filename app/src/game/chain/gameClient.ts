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





export interface __game__Move {
  attacker: string;
  defender: string;
  result: u32;
  x: u32;
  y: u32;
}


export interface __game__Shot {
  attacker: string;
  x: u32;
  y: u32;
}

export type __game__Phase = {tag: "Open", values: void} | {tag: "Committing", values: void} | {tag: "Playing", values: void} | {tag: "Finished", values: void} | {tag: "Cancelled", values: void};

export type __game__DataKey = {tag: "NextMatch", values: void} | {tag: "Match", values: readonly [u64]} | {tag: "VerifyingKey", values: void};


export interface __game__MatchState {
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
  moves: Array<__game__Move>;
  pending_attacker: string;
  pending_x: u32;
  pending_y: u32;
  phase: __game__Phase;
  player_a: string;
  player_b: Option<string>;
  stake: i128;
  timeout: u64;
  turn: string;
  winner: Option<string>;
}


export interface __game__VerifyingKey {
  alpha: Buffer;
  beta: Buffer;
  delta: Buffer;
  gamma: Buffer;
  ic: Array<Buffer>;
}

/**
 * Contract executable used for creating a new contract and used in
 * `CreateContractHostFnContext`.
 */
export type __soroban_sdk__ContractExecutable = {tag: "Wasm", values: readonly [Buffer]} | {tag: "ExternalRef", values: readonly [__soroban_sdk__ContractExecutableRef]};


/**
 * Executable referenced via a persistent storage entry owned by a contract,
 * either this contract or another contract.
 * 
 * The persistent storage entry owned by the `owner` has the `tag` as its key.
 */
export interface __soroban_sdk__ContractExecutableRef {
  owner: string;
  tag: string;
}

/**
 * Context of a single authorized call performed by an address.
 * 
 * Custom account contracts that implement `__check_auth` special function
 * receive a list of `Context` values corresponding to all the calls that
 * need to be authorized.
 */
export type __soroban_sdk__auth__Context = {tag: "Contract", values: readonly [__soroban_sdk__auth__ContractContext]} | {tag: "CreateContractHostFn", values: readonly [__soroban_sdk__auth__CreateContractHostFnContext]} | {tag: "CreateContractWithCtorHostFn", values: readonly [__soroban_sdk__auth__CreateContractWithConstructorHostFnContext]};


/**
 * Authorization context of a single contract call.
 * 
 * This struct corresponds to a `require_auth_for_args` call for an address
 * from `contract` function with `fn_name` name and `args` arguments.
 */
export interface __soroban_sdk__auth__ContractContext {
  args: Array<any>;
  contract: string;
  fn_name: string;
}


/**
 * Value of contract node in InvokerContractAuthEntry tree.
 */
export interface __soroban_sdk__auth__SubContractInvocation {
  context: __soroban_sdk__auth__ContractContext;
  sub_invocations: Array<__soroban_sdk__auth__InvokerContractAuthEntry>;
}

/**
 * A node in the tree of authorizations performed on behalf of the current
 * contract as invoker of the contracts deeper in the call stack.
 * 
 * This is used as an argument of `authorize_as_current_contract` host function.
 * 
 * This tree corresponds `require_auth[_for_args]` calls on behalf of the
 * current contract.
 */
export type __soroban_sdk__auth__InvokerContractAuthEntry = {tag: "Contract", values: readonly [__soroban_sdk__auth__SubContractInvocation]} | {tag: "CreateContractHostFn", values: readonly [__soroban_sdk__auth__CreateContractHostFnContext]} | {tag: "CreateContractWithCtorHostFn", values: readonly [__soroban_sdk__auth__CreateContractWithConstructorHostFnContext]};


/**
 * Authorization context for `create_contract` host function that creates a
 * new contract on behalf of authorizer address.
 */
export interface __soroban_sdk__auth__CreateContractHostFnContext {
  executable: __soroban_sdk__ContractExecutable;
  salt: Buffer;
}


/**
 * Authorization context for `create_contract` host function that creates a
 * new contract on behalf of authorizer address.
 * This is the same as `CreateContractHostFnContext`, but also has
 * contract constructor arguments.
 */
export interface __soroban_sdk__auth__CreateContractWithConstructorHostFnContext {
  constructor_args: Array<any>;
  executable: __soroban_sdk__ContractExecutable;
  salt: Buffer;
}

export type __soroban_sdk__address__Executable = {tag: "Wasm", values: readonly [Buffer]} | {tag: "StellarAsset", values: void} | {tag: "Account", values: void};

export interface Client {
  /**
   * Construct and simulate a fire transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  fire: ({attacker, match_id, x, y}: {attacker: string, match_id: u64, x: u32, y: u32}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a respond transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Defender opens the committed Poseidon leaf for the pending shot.
   * PANICS on any mismatch (wrong root, wrong bit, bad path/length, wrong actor).
   */
  respond: ({defender, match_id, result, salt, merkle_path}: {defender: string, match_id: u64, result: u32, salt: Buffer, merkle_path: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a get_match transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_match: ({match_id}: {match_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<__game__MatchState>>

  /**
   * Construct and simulate a get_moves transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_moves: ({match_id}: {match_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Array<__game__Move>>>

  /**
   * Construct and simulate a join_match transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  join_match: ({player, match_id}: {player: string, match_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a commit_board transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Commit a Poseidon Merkle root with a Groth16 proof that the hidden
   * board is a legal 3/2/2 fleet bound to (root, match_id, player address).
   * Panics on invalid proof, malformed/zero points, wrong match/player, or
   * a root equal to the opponent's committed root.
   */
  commit_board: ({player, match_id, root, proof}: {player: string, match_id: u64, root: Buffer, proof: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a create_match transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  create_match: ({creator, asset, stake, timeout}: {creator: string, asset: string, stake: i128, timeout: u64}, options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a claim_timeout transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Opponent claims a timeout win when `inactive` failed to perform the
   * required action (commit / fire / respond) before the deadline.
   */
  claim_timeout: ({caller, match_id, inactive}: {caller: string, match_id: u64, inactive: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a cancel_unjoined transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  cancel_unjoined: ({creator, match_id}: {creator: string, match_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {verifying_key}: {verifying_key: Buffer},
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
    return ContractClient.deploy({verifying_key}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAADDo6Z2FtZTo6TW92ZQAAAAUAAAAAAAAACGF0dGFja2VyAAAAEwAAAAAAAAAIZGVmZW5kZXIAAAATAAAAAAAAAAZyZXN1bHQAAAAAAAQAAAAAAAAAAXgAAAAAAAAEAAAAAAAAAAF5AAAAAAAABA==",
        "AAAAAQAAAAAAAAAAAAAADDo6Z2FtZTo6U2hvdAAAAAMAAAAAAAAACGF0dGFja2VyAAAAEwAAAAAAAAABeAAAAAAAAAQAAAAAAAAAAXkAAAAAAAAE",
        "AAAAAgAAAAAAAAAAAAAADTo6Z2FtZTo6UGhhc2UAAAAAAAAFAAAAAAAAAAAAAAAET3BlbgAAAAAAAAAAAAAACkNvbW1pdHRpbmcAAAAAAAAAAAAAAAAAB1BsYXlpbmcAAAAAAAAAAAAAAAAIRmluaXNoZWQAAAAAAAAAAAAAAAlDYW5jZWxsZWQAAAA=",
        "AAAAAgAAAAAAAAAAAAAADzo6Z2FtZTo6RGF0YUtleQAAAAADAAAAAAAAAAAAAAAJTmV4dE1hdGNoAAAAAAAAAQAAAAAAAAAFTWF0Y2gAAAAAAAABAAAABgAAAAAAAAAAAAAADFZlcmlmeWluZ0tleQ==",
        "AAAAAAAAAAAAAAAEZmlyZQAAAAQAAAAAAAAACGF0dGFja2VyAAAAEwAAAAAAAAAIbWF0Y2hfaWQAAAAGAAAAAAAAAAF4AAAAAAAABAAAAAAAAAABeQAAAAAAAAQAAAAA",
        "AAAAAQAAAAAAAAAAAAAAEjo6Z2FtZTo6TWF0Y2hTdGF0ZQAAAAAAFQAAAAAAAAAFYXNzZXQAAAAAAAATAAAAAAAAAAxjb21taXRtZW50X2EAAAPoAAAD7gAAACAAAAAAAAAADGNvbW1pdG1lbnRfYgAAA+gAAAPuAAAAIAAAAAAAAAAIZGVhZGxpbmUAAAAGAAAAAAAAAApmaXJlZF9vbl9hAAAAAAAGAAAAAAAAAApmaXJlZF9vbl9iAAAAAAAGAAAAAAAAAAtoYXNfcGVuZGluZwAAAAABAAAAAAAAAAloaXRzX29uX2EAAAAAAAAEAAAAAAAAAAloaXRzX29uX2IAAAAAAAAEAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAFbW92ZXMAAAAAAAPqAAAH0AAAAAw6OmdhbWU6Ok1vdmUAAAAAAAAAEHBlbmRpbmdfYXR0YWNrZXIAAAATAAAAAAAAAAlwZW5kaW5nX3gAAAAAAAAEAAAAAAAAAAlwZW5kaW5nX3kAAAAAAAAEAAAAAAAAAAVwaGFzZQAAAAAAB9AAAAANOjpnYW1lOjpQaGFzZQAAAAAAAAAAAAAIcGxheWVyX2EAAAATAAAAAAAAAAhwbGF5ZXJfYgAAA+gAAAATAAAAAAAAAAVzdGFrZQAAAAAAAAsAAAAAAAAAB3RpbWVvdXQAAAAABgAAAAAAAAAEdHVybgAAABMAAAAAAAAABndpbm5lcgAAAAAD6AAAABM=",
        "AAAAAQAAAAAAAAAAAAAAFDo6Z2FtZTo6VmVyaWZ5aW5nS2V5AAAABQAAAAAAAAAFYWxwaGEAAAAAAAPuAAAAQAAAAAAAAAAEYmV0YQAAA+4AAACAAAAAAAAAAAVkZWx0YQAAAAAAA+4AAACAAAAAAAAAAAVnYW1tYQAAAAAAA+4AAACAAAAAAAAAAAJpYwAAAAAD6gAAA+4AAABA",
        "AAAAAAAAAI5EZWZlbmRlciBvcGVucyB0aGUgY29tbWl0dGVkIFBvc2VpZG9uIGxlYWYgZm9yIHRoZSBwZW5kaW5nIHNob3QuClBBTklDUyBvbiBhbnkgbWlzbWF0Y2ggKHdyb25nIHJvb3QsIHdyb25nIGJpdCwgYmFkIHBhdGgvbGVuZ3RoLCB3cm9uZyBhY3RvcikuAAAAAAAHcmVzcG9uZAAAAAAFAAAAAAAAAAhkZWZlbmRlcgAAABMAAAAAAAAACG1hdGNoX2lkAAAABgAAAAAAAAAGcmVzdWx0AAAAAAAEAAAAAAAAAARzYWx0AAAD7gAAACAAAAAAAAAAC21lcmtsZV9wYXRoAAAAAA4AAAAA",
        "AAAAAAAAAAAAAAAJZ2V0X21hdGNoAAAAAAAAAQAAAAAAAAAIbWF0Y2hfaWQAAAAGAAAAAQAAB9AAAAASOjpnYW1lOjpNYXRjaFN0YXRlAAA=",
        "AAAAAAAAAAAAAAAJZ2V0X21vdmVzAAAAAAAAAQAAAAAAAAAIbWF0Y2hfaWQAAAAGAAAAAQAAA+oAAAfQAAAADDo6Z2FtZTo6TW92ZQ==",
        "AAAAAAAAAAAAAAAKam9pbl9tYXRjaAAAAAAAAgAAAAAAAAAGcGxheWVyAAAAAAATAAAAAAAAAAhtYXRjaF9pZAAAAAYAAAAA",
        "AAAAAAAAAQBDb21taXQgYSBQb3NlaWRvbiBNZXJrbGUgcm9vdCB3aXRoIGEgR3JvdGgxNiBwcm9vZiB0aGF0IHRoZSBoaWRkZW4KYm9hcmQgaXMgYSBsZWdhbCAzLzIvMiBmbGVldCBib3VuZCB0byAocm9vdCwgbWF0Y2hfaWQsIHBsYXllciBhZGRyZXNzKS4KUGFuaWNzIG9uIGludmFsaWQgcHJvb2YsIG1hbGZvcm1lZC96ZXJvIHBvaW50cywgd3JvbmcgbWF0Y2gvcGxheWVyLCBvcgphIHJvb3QgZXF1YWwgdG8gdGhlIG9wcG9uZW50J3MgY29tbWl0dGVkIHJvb3QuAAAADGNvbW1pdF9ib2FyZAAAAAQAAAAAAAAABnBsYXllcgAAAAAAEwAAAAAAAAAIbWF0Y2hfaWQAAAAGAAAAAAAAAARyb290AAAD7gAAACAAAAAAAAAABXByb29mAAAAAAAD7gAAAQAAAAAA",
        "AAAAAAAAAAAAAAAMY3JlYXRlX21hdGNoAAAABAAAAAAAAAAHY3JlYXRvcgAAAAATAAAAAAAAAAVhc3NldAAAAAAAABMAAAAAAAAABXN0YWtlAAAAAAAACwAAAAAAAAAHdGltZW91dAAAAAAGAAAAAQAAAAY=",
        "AAAAAAAAAIlEZXBsb3ktdGltZSBpbml0aWFsaXphdGlvbjogcGluIHRoZSBHcm90aDE2IHZlcmlmeWluZyBrZXkgaW4gaW5zdGFuY2UKc3RvcmFnZS4gVGhlcmUgaXMgbm8gc2V0dGVyLCBzbyBjYWxsZXJzIGNhbiBuZXZlciBvdmVycmlkZSB0aGUga2V5LgAAAAAAAA1fX2NvbnN0cnVjdG9yAAAAAAAAAQAAAAAAAAANdmVyaWZ5aW5nX2tleQAAAAAAA+4AAALAAAAAAA==",
        "AAAAAAAAAIJPcHBvbmVudCBjbGFpbXMgYSB0aW1lb3V0IHdpbiB3aGVuIGBpbmFjdGl2ZWAgZmFpbGVkIHRvIHBlcmZvcm0gdGhlCnJlcXVpcmVkIGFjdGlvbiAoY29tbWl0IC8gZmlyZSAvIHJlc3BvbmQpIGJlZm9yZSB0aGUgZGVhZGxpbmUuAAAAAAANY2xhaW1fdGltZW91dAAAAAAAAAMAAAAAAAAABmNhbGxlcgAAAAAAEwAAAAAAAAAIbWF0Y2hfaWQAAAAGAAAAAAAAAAhpbmFjdGl2ZQAAABMAAAAA",
        "AAAAAAAAAAAAAAAPY2FuY2VsX3Vuam9pbmVkAAAAAAIAAAAAAAAAB2NyZWF0b3IAAAAAEwAAAAAAAAAIbWF0Y2hfaWQAAAAGAAAAAA==",
        "AAAAAgAAAF9Db250cmFjdCBleGVjdXRhYmxlIHVzZWQgZm9yIGNyZWF0aW5nIGEgbmV3IGNvbnRyYWN0IGFuZCB1c2VkIGluCmBDcmVhdGVDb250cmFjdEhvc3RGbkNvbnRleHRgLgAAAAAAAAAAITo6c29yb2Jhbl9zZGs6OkNvbnRyYWN0RXhlY3V0YWJsZQAAAAAAAAIAAAABAAAAeEV4ZWN1dGFibGUgc3BlY2lmaWVkIGJ5IHRoZSBjb250cmFjdCBpbnN0YW5jZSBhcyBhIHNwZWNpZmljIFdhc20gY29udHJhY3QgY29kZSBlbnRyeSBpZGVudGlmaWVkIGJ5IGl0cyBXYXNtIHNoYTI1NiBoYXNoLgAAAARXYXNtAAAAAQAAA+4AAAAgAAAAAQAAAF9FeGVjdXRhYmxlIHJlZmVyZW5jZSB2aWEgYSBwZXJzaXN0ZW50IHN0b3JhZ2UgZW50cnkgb3duZWQgYnkgdGhpcyBjb250cmFjdCBvciBhbm90aGVyIGNvbnRyYWN0LgAAAAALRXh0ZXJuYWxSZWYAAAAAAQAAB9AAAAAkOjpzb3JvYmFuX3Nkazo6Q29udHJhY3RFeGVjdXRhYmxlUmVm",
        "AAAAAQAAAMBFeGVjdXRhYmxlIHJlZmVyZW5jZWQgdmlhIGEgcGVyc2lzdGVudCBzdG9yYWdlIGVudHJ5IG93bmVkIGJ5IGEgY29udHJhY3QsCmVpdGhlciB0aGlzIGNvbnRyYWN0IG9yIGFub3RoZXIgY29udHJhY3QuCgpUaGUgcGVyc2lzdGVudCBzdG9yYWdlIGVudHJ5IG93bmVkIGJ5IHRoZSBgb3duZXJgIGhhcyB0aGUgYHRhZ2AgYXMgaXRzIGtleS4AAAAAAAAAJDo6c29yb2Jhbl9zZGs6OkNvbnRyYWN0RXhlY3V0YWJsZVJlZgAAAAIAAAAAAAAABW93bmVyAAAAAAAAEwAAAAAAAAADdGFnAAAAABA=",
        "AAAAAgAAAONDb250ZXh0IG9mIGEgc2luZ2xlIGF1dGhvcml6ZWQgY2FsbCBwZXJmb3JtZWQgYnkgYW4gYWRkcmVzcy4KCkN1c3RvbSBhY2NvdW50IGNvbnRyYWN0cyB0aGF0IGltcGxlbWVudCBgX19jaGVja19hdXRoYCBzcGVjaWFsIGZ1bmN0aW9uCnJlY2VpdmUgYSBsaXN0IG9mIGBDb250ZXh0YCB2YWx1ZXMgY29ycmVzcG9uZGluZyB0byBhbGwgdGhlIGNhbGxzIHRoYXQKbmVlZCB0byBiZSBhdXRob3JpemVkLgAAAAAAAAAAHDo6c29yb2Jhbl9zZGs6OmF1dGg6OkNvbnRleHQAAAADAAAAAQAAABRDb250cmFjdCBpbnZvY2F0aW9uLgAAAAhDb250cmFjdAAAAAEAAAfQAAAAJDo6c29yb2Jhbl9zZGs6OmF1dGg6OkNvbnRyYWN0Q29udGV4dAAAAAEAAAA9Q29udHJhY3QgdGhhdCBoYXMgYSBjb25zdHJ1Y3RvciB3aXRoIG5vIGFyZ3VtZW50cyBpcyBjcmVhdGVkLgAAAAAAABRDcmVhdGVDb250cmFjdEhvc3RGbgAAAAEAAAfQAAAAMDo6c29yb2Jhbl9zZGs6OmF1dGg6OkNyZWF0ZUNvbnRyYWN0SG9zdEZuQ29udGV4dAAAAAEAAABEQ29udHJhY3QgdGhhdCBoYXMgYSBjb25zdHJ1Y3RvciB3aXRoIDEgb3IgbW9yZSBhcmd1bWVudHMgaXMgY3JlYXRlZC4AAAAcQ3JlYXRlQ29udHJhY3RXaXRoQ3Rvckhvc3RGbgAAAAEAAAfQAAAAPzo6c29yb2Jhbl9zZGs6OmF1dGg6OkNyZWF0ZUNvbnRyYWN0V2l0aENvbnN0cnVjdG9ySG9zdEZuQ29udGV4dAA=",
        "AAAAAQAAAL1BdXRob3JpemF0aW9uIGNvbnRleHQgb2YgYSBzaW5nbGUgY29udHJhY3QgY2FsbC4KClRoaXMgc3RydWN0IGNvcnJlc3BvbmRzIHRvIGEgYHJlcXVpcmVfYXV0aF9mb3JfYXJnc2AgY2FsbCBmb3IgYW4gYWRkcmVzcwpmcm9tIGBjb250cmFjdGAgZnVuY3Rpb24gd2l0aCBgZm5fbmFtZWAgbmFtZSBhbmQgYGFyZ3NgIGFyZ3VtZW50cy4AAAAAAAAAAAAAJDo6c29yb2Jhbl9zZGs6OmF1dGg6OkNvbnRyYWN0Q29udGV4dAAAAAMAAAAAAAAABGFyZ3MAAAPqAAAAAAAAAAAAAAAIY29udHJhY3QAAAATAAAAAAAAAAdmbl9uYW1lAAAAABE=",
        "AAAAAQAAADhWYWx1ZSBvZiBjb250cmFjdCBub2RlIGluIEludm9rZXJDb250cmFjdEF1dGhFbnRyeSB0cmVlLgAAAAAAAAAqOjpzb3JvYmFuX3Nkazo6YXV0aDo6U3ViQ29udHJhY3RJbnZvY2F0aW9uAAAAAAACAAAAAAAAAAdjb250ZXh0AAAAB9AAAAAkOjpzb3JvYmFuX3Nkazo6YXV0aDo6Q29udHJhY3RDb250ZXh0AAAAAAAAAA9zdWJfaW52b2NhdGlvbnMAAAAD6gAAB9AAAAAtOjpzb3JvYmFuX3Nkazo6YXV0aDo6SW52b2tlckNvbnRyYWN0QXV0aEVudHJ5AAAA",
        "AAAAAgAAAS9BIG5vZGUgaW4gdGhlIHRyZWUgb2YgYXV0aG9yaXphdGlvbnMgcGVyZm9ybWVkIG9uIGJlaGFsZiBvZiB0aGUgY3VycmVudApjb250cmFjdCBhcyBpbnZva2VyIG9mIHRoZSBjb250cmFjdHMgZGVlcGVyIGluIHRoZSBjYWxsIHN0YWNrLgoKVGhpcyBpcyB1c2VkIGFzIGFuIGFyZ3VtZW50IG9mIGBhdXRob3JpemVfYXNfY3VycmVudF9jb250cmFjdGAgaG9zdCBmdW5jdGlvbi4KClRoaXMgdHJlZSBjb3JyZXNwb25kcyBgcmVxdWlyZV9hdXRoW19mb3JfYXJnc11gIGNhbGxzIG9uIGJlaGFsZiBvZiB0aGUKY3VycmVudCBjb250cmFjdC4AAAAAAAAAAC06OnNvcm9iYW5fc2RrOjphdXRoOjpJbnZva2VyQ29udHJhY3RBdXRoRW50cnkAAAAAAAADAAAAAQAAABJJbnZva2UgYSBjb250cmFjdC4AAAAAAAhDb250cmFjdAAAAAEAAAfQAAAAKjo6c29yb2Jhbl9zZGs6OmF1dGg6OlN1YkNvbnRyYWN0SW52b2NhdGlvbgAAAAAAAQAAADVDcmVhdGUgYSBjb250cmFjdCBwYXNzaW5nIDAgYXJndW1lbnRzIHRvIGNvbnN0cnVjdG9yLgAAAAAAABRDcmVhdGVDb250cmFjdEhvc3RGbgAAAAEAAAfQAAAAMDo6c29yb2Jhbl9zZGs6OmF1dGg6OkNyZWF0ZUNvbnRyYWN0SG9zdEZuQ29udGV4dAAAAAEAAAA9Q3JlYXRlIGEgY29udHJhY3QgcGFzc2luZyAwIG9yIG1vcmUgYXJndW1lbnRzIHRvIGNvbnN0cnVjdG9yLgAAAAAAABxDcmVhdGVDb250cmFjdFdpdGhDdG9ySG9zdEZuAAAAAQAAB9AAAAA/Ojpzb3JvYmFuX3Nkazo6YXV0aDo6Q3JlYXRlQ29udHJhY3RXaXRoQ29uc3RydWN0b3JIb3N0Rm5Db250ZXh0AA==",
        "AAAAAQAAAHZBdXRob3JpemF0aW9uIGNvbnRleHQgZm9yIGBjcmVhdGVfY29udHJhY3RgIGhvc3QgZnVuY3Rpb24gdGhhdCBjcmVhdGVzIGEKbmV3IGNvbnRyYWN0IG9uIGJlaGFsZiBvZiBhdXRob3JpemVyIGFkZHJlc3MuAAAAAAAAAAAAMDo6c29yb2Jhbl9zZGs6OmF1dGg6OkNyZWF0ZUNvbnRyYWN0SG9zdEZuQ29udGV4dAAAAAIAAAAAAAAACmV4ZWN1dGFibGUAAAAAB9AAAAAhOjpzb3JvYmFuX3Nkazo6Q29udHJhY3RFeGVjdXRhYmxlAAAAAAAAAAAAAARzYWx0AAAD7gAAACA=",
        "AAAAAQAAANZBdXRob3JpemF0aW9uIGNvbnRleHQgZm9yIGBjcmVhdGVfY29udHJhY3RgIGhvc3QgZnVuY3Rpb24gdGhhdCBjcmVhdGVzIGEKbmV3IGNvbnRyYWN0IG9uIGJlaGFsZiBvZiBhdXRob3JpemVyIGFkZHJlc3MuClRoaXMgaXMgdGhlIHNhbWUgYXMgYENyZWF0ZUNvbnRyYWN0SG9zdEZuQ29udGV4dGAsIGJ1dCBhbHNvIGhhcwpjb250cmFjdCBjb25zdHJ1Y3RvciBhcmd1bWVudHMuAAAAAAAAAAAAPzo6c29yb2Jhbl9zZGs6OmF1dGg6OkNyZWF0ZUNvbnRyYWN0V2l0aENvbnN0cnVjdG9ySG9zdEZuQ29udGV4dAAAAAADAAAAAAAAABBjb25zdHJ1Y3Rvcl9hcmdzAAAD6gAAAAAAAAAAAAAACmV4ZWN1dGFibGUAAAAAB9AAAAAhOjpzb3JvYmFuX3Nkazo6Q29udHJhY3RFeGVjdXRhYmxlAAAAAAAAAAAAAARzYWx0AAAD7gAAACA=",
        "AAAAAgAAAAAAAAAAAAAAIjo6c29yb2Jhbl9zZGs6OmFkZHJlc3M6OkV4ZWN1dGFibGUAAAAAAAMAAAABAAAAAAAAAARXYXNtAAAAAQAAA+4AAAAgAAAAAAAAAAAAAAAMU3RlbGxhckFzc2V0AAAAAAAAAAAAAAAHQWNjb3VudAA=" ]),
      options
    )
  }
  public readonly fromJSON = {
    fire: this.txFromJSON<null>,
        respond: this.txFromJSON<null>,
        get_match: this.txFromJSON<__game__MatchState>,
        get_moves: this.txFromJSON<Array<__game__Move>>,
        join_match: this.txFromJSON<null>,
        commit_board: this.txFromJSON<null>,
        create_match: this.txFromJSON<u64>,
        claim_timeout: this.txFromJSON<null>,
        cancel_unjoined: this.txFromJSON<null>
  }
}
// Backwards-compatible aliases for the generated contract types.
export type MatchState = __game__MatchState;
export type Move = __game__Move;
export type Phase = __game__Phase;
