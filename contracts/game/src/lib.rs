#![no_std]
//! Orbit Duel game contract (Tier 1, commitment + opening, NOT zero-knowledge).
//!
//! Hidden board = Merkle commitment over 64 leaves (36 board cells + 28 zero
//! padding leaves). Leaf i = sha256(cell_bit_byte || salt_i[32]).
//! Internal node = sha256(left[32] || right[32]). All hashing uses Soroban's
//! built-in sha256.
//!
//! Flow:
//!   create_match -> join_match -> commit_board (both) -> fire/respond loop
//!   -> at 7 hits, reveal both boards+salts -> payout.
//! Illegal reveal or a missing reveal / action before timeout forfeits the pot.

use soroban_sdk::{
    contract, contractimpl, contracttype, token, vec, Address, Bytes, BytesN, Env, Vec,
};

const GRID: u32 = 6;
const CELLS: u32 = 36;
const LEAVES: u32 = 64;
const DEPTH: u32 = 6;
const SHIP_CELLS: u32 = 7;
const PATH_BYTES: u32 = DEPTH * 32; // 192
const SALTS_BYTES: u32 = LEAVES * 32; // 2048
const DEFAULT_TIMEOUT: u64 = 60;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Phase {
    Open,
    Committing,
    Playing,
    Reveal,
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
    pub revealed_a: bool,
    pub revealed_b: bool,
    pub hits_on_a: u32,
    pub hits_on_b: u32,
    pub fired_on_a: u64,
    pub fired_on_b: u64,
    pub pending_winner: Option<Address>,
    pub winner: Option<Address>,
    pub deadline: u64,
    pub moves: Vec<Move>,
}

#[contracttype]
enum DataKey {
    NextMatch,
    Match(u64),
}

#[contract]
pub struct GameContract;

#[contractimpl]
impl GameContract {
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
            revealed_a: false,
            revealed_b: false,
            hits_on_a: 0,
            hits_on_b: 0,
            fired_on_a: 0,
            fired_on_b: 0,
            pending_winner: None,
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

    pub fn commit_board(env: Env, player: Address, match_id: u64, commitment: BytesN<32>) {
        player.require_auth();
        let mut m = load(&env, match_id);
        assert!(m.phase == Phase::Committing, "not committing phase");

        if player == m.player_a {
            assert!(m.commitment_a.is_none(), "already committed");
            m.commitment_a = Some(commitment);
        } else {
            assert!(Some(player.clone()) == m.player_b, "not a player");
            assert!(m.commitment_b.is_none(), "already committed");
            m.commitment_b = Some(commitment);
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

    /// Defender opens the committed leaf for the pending shot.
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
        let leaf = leaf_hash(&env, result as u8, &salt.to_array());
        let root = merkle_root_from_leaf(&env, leaf, idx, &merkle_path);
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
            m.phase = Phase::Reveal;
            m.pending_winner = Some(attacker);
        } else {
            // Players alternate firing.
            m.turn = defender;
        }
        save(&env, &m);
    }

    /// Reveal full board (36 bytes of 0/1) and 64 salts (2048 bytes).
    /// Returns true if valid; false if the reveal was invalid and the player
    /// forfeited the pot immediately to the opponent.
    pub fn reveal(env: Env, player: Address, match_id: u64, board: Bytes, salts: Bytes) -> bool {
        player.require_auth();
        let mut m = load(&env, match_id);
        assert!(m.phase == Phase::Reveal, "not reveal phase");
        assert!(player == m.player_a || Some(player.clone()) == m.player_b, "not a player");

        let already = if player == m.player_a {
            m.revealed_a
        } else {
            m.revealed_b
        };
        assert!(!already, "already revealed");

        let commitment = commitment_of(&m, &player).expect("no commitment");
        let valid = verify_reveal(&env, &m, &player, &commitment, &board, &salts);
        if !valid {
            let opponent = other_player(&m, &player);
            finish(&env, &mut m, &opponent);
            return false;
        }

        if player == m.player_a {
            m.revealed_a = true;
        } else {
            m.revealed_b = true;
        }
        m.deadline = env.ledger().timestamp() + m.timeout;

        if m.revealed_a && m.revealed_b {
            let winner = m.pending_winner.clone().expect("no pending winner");
            finish(&env, &mut m, &winner);
        } else {
            save(&env, &m);
        }
        true
    }

    /// Opponent claims a timeout win when `inactive` failed to perform the
    /// required action (commit / fire / respond / reveal) before the deadline.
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
            Phase::Reveal => {
                if inactive == m.player_a {
                    !m.revealed_a
                } else {
                    !m.revealed_b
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

fn sha256(env: &Env, data: &[u8]) -> [u8; 32] {
    let b = Bytes::from_slice(env, data);
    env.crypto().sha256(&b).to_bytes().to_array()
}

fn leaf_hash(env: &Env, bit: u8, salt: &[u8; 32]) -> [u8; 32] {
    let mut data = [0u8; 33];
    data[0] = bit;
    data[1..33].copy_from_slice(salt);
    sha256(env, &data)
}

fn merkle_root_from_leaf(env: &Env, leaf: [u8; 32], index: u32, path: &Bytes) -> BytesN<32> {
    let mut node = leaf;
    let mut idx = index;
    for level in 0..DEPTH {
        let start = level * 32;
        let mut sib = [0u8; 32];
        for j in 0..32 {
            sib[j as usize] = path.get(start + j).expect("bad merkle path");
        }
        let mut data = [0u8; 64];
        if idx & 1 == 0 {
            data[0..32].copy_from_slice(&node);
            data[32..64].copy_from_slice(&sib);
        } else {
            data[0..32].copy_from_slice(&sib);
            data[32..64].copy_from_slice(&node);
        }
        node = sha256(env, &data);
        idx >>= 1;
    }
    BytesN::from_array(env, &node)
}

fn merkle_root_from_reveal(env: &Env, board: &Bytes, salts: &Bytes) -> Option<BytesN<32>> {
    if board.len() != CELLS || salts.len() != SALTS_BYTES {
        return None;
    }
    let mut nodes = [[0u8; 32]; 64];
    for i in 0..LEAVES {
        let bit = if i < CELLS {
            let b = board.get(i)?;
            if b > 1 {
                return None;
            }
            b
        } else {
            0
        };
        let start = i * 32;
        let mut salt = [0u8; 32];
        for j in 0..32 {
            salt[j as usize] = salts.get(start + j)?;
        }
        nodes[i as usize] = leaf_hash(env, bit, &salt);
    }
    let mut n = LEAVES;
    while n > 1 {
        let half = n / 2;
        for i in 0..half {
            let mut data = [0u8; 64];
            data[0..32].copy_from_slice(&nodes[(2 * i) as usize]);
            data[32..64].copy_from_slice(&nodes[(2 * i + 1) as usize]);
            nodes[i as usize] = sha256(env, &data);
        }
        n = half;
    }
    Some(BytesN::from_array(env, &nodes[0]))
}

fn verify_reveal(
    env: &Env,
    m: &MatchState,
    player: &Address,
    commitment: &BytesN<32>,
    board: &Bytes,
    salts: &Bytes,
) -> bool {
    if board.len() != CELLS || salts.len() != SALTS_BYTES {
        return false;
    }
    let root = match merkle_root_from_reveal(env, board, salts) {
        Some(r) => r,
        None => return false,
    };
    if root != *commitment {
        return false;
    }

    let mut cells = [0u8; 36];
    for i in 0..CELLS {
        cells[i as usize] = match board.get(i) {
            Some(b) => b,
            None => return false,
        };
    }
    if !is_legal_fleet(&cells) {
        return false;
    }

    // Every earlier response against this player's board must match the reveal.
    for i in 0..m.moves.len() {
        let mv = m.moves.get(i).unwrap();
        if mv.defender == *player {
            let idx = (mv.y * GRID + mv.x) as usize;
            if cells[idx] as u32 != mv.result {
                return false;
            }
        }
    }
    true
}

fn is_legal_fleet(board: &[u8; 36]) -> bool {
    let mut ones = 0u32;
    for i in 0..36 {
        if board[i] > 1 {
            return false;
        }
        ones += board[i] as u32;
    }
    if ones != SHIP_CELLS {
        return false;
    }

    // Try every length-3 placement, then every pair of length-2 placements.
    for y in 0..6u32 {
        for x in 0..4u32 {
            let mut rem = *board;
            if clear_if_present(&mut rem, x, y, 3, true) {
                if cover_two_len2(&rem) {
                    return true;
                }
            }
        }
    }
    for x in 0..6u32 {
        for y in 0..4u32 {
            let mut rem = *board;
            if clear_if_present(&mut rem, x, y, 3, false) {
                if cover_two_len2(&rem) {
                    return true;
                }
            }
        }
    }
    false
}

fn clear_if_present(rem: &mut [u8; 36], x: u32, y: u32, len: u32, horizontal: bool) -> bool {
    for k in 0..len {
        let (cx, cy) = if horizontal { (x + k, y) } else { (x, y + k) };
        let idx = (cy * 6 + cx) as usize;
        if rem[idx] != 1 {
            return false;
        }
    }
    for k in 0..len {
        let (cx, cy) = if horizontal { (x + k, y) } else { (x, y + k) };
        rem[(cy * 6 + cx) as usize] = 0;
    }
    true
}

fn count_ones(board: &[u8; 36]) -> u32 {
    let mut n = 0;
    for i in 0..36 {
        n += board[i] as u32;
    }
    n
}

fn cover_two_len2(rem: &[u8; 36]) -> bool {
    if count_ones(rem) != 4 {
        return false;
    }
    for y in 0..6u32 {
        for x in 0..5u32 {
            let mut tmp = *rem;
            if clear_if_present(&mut tmp, x, y, 2, true) {
                if is_single_len2(&tmp) {
                    return true;
                }
            }
        }
    }
    for x in 0..6u32 {
        for y in 0..5u32 {
            let mut tmp = *rem;
            if clear_if_present(&mut tmp, x, y, 2, false) {
                if is_single_len2(&tmp) {
                    return true;
                }
            }
        }
    }
    false
}

fn is_single_len2(rem: &[u8; 36]) -> bool {
    if count_ones(rem) != 2 {
        return false;
    }
    let mut first = None;
    let mut second = None;
    for y in 0..6u32 {
        for x in 0..6u32 {
            if rem[(y * 6 + x) as usize] == 1 {
                if first.is_none() {
                    first = Some((x, y));
                } else {
                    second = Some((x, y));
                }
            }
        }
    }
    match (first, second) {
        (Some((x1, y1)), Some((x2, y2))) => {
            (y1 == y2 && x2 == x1 + 1) || (x1 == x2 && y2 == y1 + 1)
        }
        _ => false,
    }
}

#[cfg(test)]
mod test {
    extern crate std;
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::token::{Client as TokenClient, StellarAssetClient};
    use soroban_sdk::{Address, Bytes, BytesN, Env};

    const STAKE: i128 = 100;

    struct BoardData {
        cells: [u8; 36],
        salts: [[u8; 32]; 64],
        root: [u8; 32],
        levels: std::vec::Vec<std::vec::Vec<[u8; 32]>>,
    }

    fn h(env: &Env, data: &[u8]) -> [u8; 32] {
        let b = Bytes::from_slice(env, data);
        env.crypto().sha256(&b).to_bytes().to_array()
    }

    fn make_board(env: &Env, cells: [u8; 36], seed: u8) -> BoardData {
        let mut salts = [[0u8; 32]; 64];
        for i in 0..64usize {
            let mut s = [0u8; 32];
            for j in 0..32usize {
                s[j] = seed.wrapping_add((i * 7 + j) as u8);
            }
            salts[i] = s;
        }
        let mut level0 = std::vec::Vec::new();
        for i in 0..64usize {
            let bit = if i < 36 { cells[i] } else { 0 };
            let mut data = [0u8; 33];
            data[0] = bit;
            data[1..33].copy_from_slice(&salts[i]);
            level0.push(h(env, &data));
        }
        let mut levels = std::vec::Vec::new();
        levels.push(level0);
        while levels.last().unwrap().len() > 1 {
            let prev = levels.last().unwrap();
            let mut next = std::vec::Vec::new();
            for i in 0..prev.len() / 2 {
                let mut data = [0u8; 64];
                data[0..32].copy_from_slice(&prev[2 * i]);
                data[32..64].copy_from_slice(&prev[2 * i + 1]);
                next.push(h(env, &data));
            }
            levels.push(next);
        }
        let root = levels.last().unwrap()[0];
        BoardData {
            cells,
            salts,
            root,
            levels,
        }
    }

    fn commitment(env: &Env, b: &BoardData) -> BytesN<32> {
        BytesN::from_array(env, &b.root)
    }

    fn path(env: &Env, b: &BoardData, idx: u32) -> Bytes {
        let mut out = [0u8; 192];
        let mut i = idx;
        for level in 0..6usize {
            let sib = (i as usize) ^ 1;
            out[level * 32..(level + 1) * 32].copy_from_slice(&b.levels[level][sib]);
            i >>= 1;
        }
        Bytes::from_slice(env, &out)
    }

    fn board_bytes(env: &Env, b: &BoardData) -> Bytes {
        Bytes::from_slice(env, &b.cells)
    }

    fn salts_bytes(env: &Env, b: &BoardData) -> Bytes {
        let mut flat = [0u8; 2048];
        for i in 0..64usize {
            flat[i * 32..(i + 1) * 32].copy_from_slice(&b.salts[i]);
        }
        Bytes::from_slice(env, &flat)
    }

    fn legal_board_a() -> [u8; 36] {
        let mut c = [0u8; 36];
        // length 3 horizontal at row 0 cols 0..3
        c[0] = 1;
        c[1] = 1;
        c[2] = 1;
        // length 2 horizontal at row 2 cols 1..3
        c[2 * 6 + 1] = 1;
        c[2 * 6 + 2] = 1;
        // length 2 vertical at col 4 rows 4..6
        c[4 * 6 + 4] = 1;
        c[5 * 6 + 4] = 1;
        c
    }

    fn legal_board_b() -> [u8; 36] {
        let mut c = [0u8; 36];
        // length 3 vertical at col 5 rows 0..3
        c[0 * 6 + 5] = 1;
        c[1 * 6 + 5] = 1;
        c[2 * 6 + 5] = 1;
        // length 2 horizontal at row 3 cols 0..2
        c[3 * 6 + 0] = 1;
        c[3 * 6 + 1] = 1;
        // length 2 vertical at col 2 rows 4..6
        c[4 * 6 + 2] = 1;
        c[5 * 6 + 2] = 1;
        c
    }

    fn setup<'a>(env: &'a Env) -> (GameContractClient<'a>, Address, Address, Address, Address) {
        env.mock_all_auths();
        env.ledger().set_timestamp(1_000);
        let p1 = Address::generate(env);
        let p2 = Address::generate(env);
        let admin = Address::generate(env);
        let sac = env.register_stellar_asset_contract_v2(admin);
        let asset = sac.address();
        let token_admin = StellarAssetClient::new(env, &asset);
        token_admin.mint(&p1, &(STAKE * 10));
        token_admin.mint(&p2, &(STAKE * 10));
        let contract_id = env.register(GameContract, ());
        let client = GameContractClient::new(env, &contract_id);
        (client, asset, p1, p2, contract_id)
    }

    fn bal(env: &Env, asset: &Address, who: &Address) -> i128 {
        TokenClient::new(env, asset).balance(who)
    }

    fn start_committed<'a>(
        env: &'a Env,
        client: &GameContractClient<'a>,
        asset: &Address,
        p1: &Address,
        p2: &Address,
        ba: &BoardData,
        bb: &BoardData,
    ) -> u64 {
        let id = client.create_match(p1, asset, &STAKE, &60);
        client.join_match(p2, &id);
        client.commit_board(p1, &id, &commitment(env, ba));
        client.commit_board(p2, &id, &commitment(env, bb));
        id
    }

    fn open_and_respond(
        env: &Env,
        client: &GameContractClient<'_>,
        defender: &Address,
        board: &BoardData,
        id: u64,
        x: u32,
        y: u32,
    ) {
        let idx = y * 6 + x;
        let result = board.cells[idx as usize] as u32;
        client.respond(
            defender,
            &id,
            &result,
            &BytesN::from_array(env, &board.salts[idx as usize]),
            &path(env, board, idx),
        );
    }

    fn play_to_reveal_p1_wins(
        env: &Env,
        client: &GameContractClient<'_>,
        p1: &Address,
        p2: &Address,
        ba: &BoardData,
        bb: &BoardData,
        id: u64,
    ) {
        let hit_cells = [5u32, 11, 17, 18, 19, 26, 32]; // p2 legal board cells
        let water_cells = [3u32, 4, 5, 6, 7, 8]; // water on p1 board
        for k in 0..7usize {
            let hc = hit_cells[k];
            client.fire(p1, &id, &(hc % 6), &(hc / 6));
            open_and_respond(env, client, p2, bb, id, hc % 6, hc / 6);
            if k < 6 {
                let wc = water_cells[k];
                client.fire(p2, &id, &(wc % 6), &(wc / 6));
                open_and_respond(env, client, p1, ba, id, wc % 6, wc / 6);
            }
        }
        let m = client.get_match(&id);
        assert!(m.phase == Phase::Reveal);
        assert_eq!(m.hits_on_b, 7);
    }

    #[test]
    fn happy_path_commit_play_reveal_payout() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);

        assert_eq!(bal(&env, &asset, &p1), STAKE * 9);
        assert_eq!(bal(&env, &asset, &p2), STAKE * 9);

        play_to_reveal_p1_wins(&env, &client, &p1, &p2, &ba, &bb, id);

        assert!(client.reveal(&p1, &id, &board_bytes(&env, &ba), &salts_bytes(&env, &ba)));
        let m = client.get_match(&id);
        assert!(m.phase == Phase::Reveal);
        assert!(client.reveal(&p2, &id, &board_bytes(&env, &bb), &salts_bytes(&env, &bb)));
        let m = client.get_match(&id);
        assert!(m.phase == Phase::Finished);
        assert_eq!(m.winner, Some(p1.clone()));
        assert_eq!(bal(&env, &asset, &p1), STAKE * 11);
        assert_eq!(bal(&env, &asset, &p2), STAKE * 9);
    }

    #[test]
    #[should_panic(expected = "merkle opening mismatch")]
    fn respond_wrong_salt_panics() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        client.fire(&p1, &id, &5, &0);
        client.respond(&p2, &id, &1, &BytesN::from_array(&env, &[0xFF; 32]), &path(&env, &bb, 5));
    }

    #[test]
    #[should_panic(expected = "merkle opening mismatch")]
    fn respond_false_hit_miss_panics() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        client.fire(&p1, &id, &5, &0);
        // Claim miss on a ship cell using the real salt/path but wrong bit.
        client.respond(&p2, &id, &0, &BytesN::from_array(&env, &bb.salts[5]), &path(&env, &bb, 5));
    }

    #[test]
    #[should_panic(expected = "merkle opening mismatch")]
    fn respond_tampered_path_panics() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        client.fire(&p1, &id, &5, &0);
        let mut p = [0u8; 192];
        let orig = path(&env, &bb, 5);
        for i in 0..192u32 {
            p[i as usize] = orig.get(i).unwrap();
        }
        p[0] ^= 0xFF;
        client.respond(&p2, &id, &1, &BytesN::from_array(&env, &bb.salts[5]), &Bytes::from_array(&env, &p));
    }

    #[test]
    #[should_panic(expected = "not the defender")]
    fn respond_by_attacker_panics() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        client.fire(&p1, &id, &5, &0);
        client.respond(&p1, &id, &1, &BytesN::from_array(&env, &bb.salts[5]), &path(&env, &bb, 5));
    }

    #[test]
    #[should_panic(expected = "not your turn")]
    fn fire_out_of_turn_panics() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        client.fire(&p2, &id, &0, &0);
    }

    #[test]
    #[should_panic(expected = "shot out of bounds")]
    fn fire_out_of_bounds_panics() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        client.fire(&p1, &id, &6, &0);
    }

    #[test]
    #[should_panic(expected = "cell already fired")]
    fn fire_duplicate_cell_panics() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        client.fire(&p1, &id, &5, &0);
        open_and_respond(&env, &client, &p2, &bb, id, 5, 0);
        client.fire(&p2, &id, &3, &0);
        open_and_respond(&env, &client, &p1, &ba, id, 3, 0);
        client.fire(&p1, &id, &5, &0);
    }

    #[test]
    fn reveal_illegal_fleet_forfeits_pot() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        // Illegal: diagonal cells plus one extra cell; no straight 3/2/2 fleet.
        let mut bad = [0u8; 36];
        for i in 0..6 {
            bad[i * 7] = 1;
        }
        bad[2] = 1;
        let bb = make_board(&env, bad, 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);

        let hit_cells = [0u32, 7, 14, 21, 28, 35, 2];
        let water_cells = [3u32, 4, 5, 6, 7, 8];
        for k in 0..7usize {
            let hc = hit_cells[k];
            client.fire(&p1, &id, &(hc % 6), &(hc / 6));
            open_and_respond(&env, &client, &p2, &bb, id, hc % 6, hc / 6);
            if k < 6 {
                let wc = water_cells[k];
                client.fire(&p2, &id, &(wc % 6), &(wc / 6));
                open_and_respond(&env, &client, &p1, &ba, id, wc % 6, wc / 6);
            }
        }
        assert!(client.get_match(&id).phase == Phase::Reveal);
        let ok = client.reveal(&p2, &id, &board_bytes(&env, &bb), &salts_bytes(&env, &bb));
        assert!(!ok);
        let m = client.get_match(&id);
        assert!(m.phase == Phase::Finished);
        assert_eq!(m.winner, Some(p1.clone()));
        assert_eq!(bal(&env, &asset, &p1), STAKE * 11);
    }

    #[test]
    fn reveal_bad_commitment_forfeits_pot() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        play_to_reveal_p1_wins(&env, &client, &p1, &p2, &ba, &bb, id);
        // Wrong salts -> root mismatch -> forfeit.
        let ok = client.reveal(&p2, &id, &board_bytes(&env, &bb), &salts_bytes(&env, &ba));
        assert!(!ok);
        let m = client.get_match(&id);
        assert!(m.phase == Phase::Finished);
        assert_eq!(m.winner, Some(p1.clone()));
    }

    #[test]
    fn missing_reveal_timeout_forfeits_pot() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        play_to_reveal_p1_wins(&env, &client, &p1, &p2, &ba, &bb, id);
        assert!(client.reveal(&p1, &id, &board_bytes(&env, &ba), &salts_bytes(&env, &ba)));
        let deadline = client.get_match(&id).deadline;
        env.ledger().set_timestamp(deadline + 1);
        client.claim_timeout(&p1, &id, &p2);
        let m = client.get_match(&id);
        assert!(m.phase == Phase::Finished);
        assert_eq!(m.winner, Some(p1.clone()));
        assert_eq!(bal(&env, &asset, &p1), STAKE * 11);
    }

    #[test]
    fn missing_respond_timeout_forfeits_pot() {
        let env = Env::default();
        let (client, asset, p1, p2, _) = setup(&env);
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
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
        let ba = make_board(&env, legal_board_a(), 1);
        let bb = make_board(&env, legal_board_b(), 50);
        let id = start_committed(&env, &client, &asset, &p1, &p2, &ba, &bb);
        client.fire(&p1, &id, &5, &0);
        open_and_respond(&env, &client, &p2, &bb, id, 5, 0);
        // Now p2's turn to fire; let them time out.
        let deadline = client.get_match(&id).deadline;
        env.ledger().set_timestamp(deadline + 1);
        client.claim_timeout(&p1, &id, &p2);
        assert_eq!(client.get_match(&id).winner, Some(p1.clone()));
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
}
