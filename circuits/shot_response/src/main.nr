// Orbit Duel - shot response circuit.
// Proves that a hit/miss answer matches a cell of the committed 6x6 board
// without revealing the rest of the board.
//
// Public inputs (in this order, 32 bytes big-endian each on-chain):
//   commitment, x, y, result
// Private inputs: board[36] (bits), salt

fn poseidon2_hash<let N: u32>(input: [Field; N]) -> Field {
    // Mirrors std::hash::poseidon2::Poseidon2::hash (rate 3, capacity 1,
    // iv = len * 2^64) using the public poseidon2_permutation builtin.
    let two_pow_64 = 18446744073709551616;
    let iv: Field = (N as Field) * two_pow_64;
    let mut state: [Field; 4] = [0; 4];
    state[3] = iv;
    let mut cache: [Field; 3] = [0; 3];
    let mut cache_size: u32 = 0;
    for i in 0..N {
        if cache_size == 3 {
            for j in 0..3 {
                state[j] += cache[j];
            }
            state = std::hash::poseidon2_permutation(state, 4);
            cache[0] = input[i];
            cache_size = 1;
        } else {
            cache[cache_size] = input[i];
            cache_size += 1;
        }
    }
    for i in 0..3 {
        if i < cache_size {
            state[i] += cache[i];
        }
    }
    state = std::hash::poseidon2_permutation(state, 4);
    state[0]
}

fn main(
    board: [Field; 36],
    salt: Field,
    commitment: pub Field,
    x: pub Field,
    y: pub Field,
    result: pub Field,
) {
    // Board cells are bits.
    for i in 0..36 {
        assert(board[i] * (board[i] - 1) == 0);
    }
    // Result is a bit.
    assert(result * (result - 1) == 0);
    // Shot coordinates are inside the 6x6 grid.
    let mut x_ok = false;
    let mut y_ok = false;
    for i in 0..6 {
        if x == i as Field {
            x_ok = true;
        }
        if y == i as Field {
            y_ok = true;
        }
    }
    assert(x_ok);
    assert(y_ok);

    // commitment == Poseidon2(board || salt)
    let mut preimage: [Field; 37] = [0; 37];
    for i in 0..36 {
        preimage[i] = board[i];
    }
    preimage[36] = salt;
    assert(poseidon2_hash(preimage) == commitment);

    // result == board[y*6 + x]
    let idx = y * 6 + x;
    let mut cell: Field = 0;
    for i in 0..36 {
        if (i as Field) == idx {
            cell = board[i];
        }
    }
    assert(cell == result);
}

#[test]
fn test_shot_response() {
    let board: [Field; 36] = [
        1, 1, 1, 0, 0, 0,
        0, 0, 0, 0, 0, 0,
        0, 1, 1, 0, 0, 0,
        0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 1, 0,
        0, 0, 0, 0, 0, 0,
    ];
    let salt = 42;
    let mut preimage: [Field; 37] = [0; 37];
    for i in 0..36 {
        preimage[i] = board[i];
    }
    preimage[36] = salt;
    let commitment = poseidon2_hash(preimage);
    // (x=1, y=0) is a ship cell -> hit
    main(board, salt, commitment, 1, 0, 1);
    // (x=0, y=1) is water -> miss
    main(board, salt, commitment, 0, 1, 0);
}
