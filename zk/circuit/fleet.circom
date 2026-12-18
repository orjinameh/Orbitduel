pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/bitify.circom";

// Reads board[idx] for idx in 0..35 with a 36-to-1 selector.
template BoardAt() {
    signal input idx;
    signal input board[36];
    signal output bit;

    signal acc[37];
    component eq[36];
    signal term[36];
    acc[0] <== 0;
    for (var j = 0; j < 36; j++) {
        eq[j] = IsEqual();
        eq[j].in[0] <== idx;
        eq[j].in[1] <== j;
        term[j] <== eq[j].out * board[j];
        acc[j + 1] <== acc[j] + term[j];
    }
    bit <== acc[36];
}

template NotEqual() {
    signal input a;
    signal input b;
    component eq = IsEqual();
    eq.in[0] <== a;
    eq.in[1] <== b;
    eq.out === 0;
}

// Proves:
//  - private board[36] is a legal 3/2/2 fleet (one length-3, two length-2,
//    straight, in bounds, non-overlapping), using private placement hints;
//  - public root is the Poseidon Merkle root over 64 leaves where
//    leaf_i = Poseidon(board[i], salts[i]) for i < 36 and padding leaves
//    36..63 are the constant 0;
//  - public matchId and addressHash bind the proof to one match and player.
//
// Public signals (order): root, matchId, addressHash.
template Fleet() {
    signal input board[36];
    signal input salts[36];
    // private witness hints: ship placements (lengths 3,2,2)
    signal input shipX[3];
    signal input shipY[3];
    signal input shipDir[3];
    signal input matchId;
    signal input addressHash;
    signal output root;

    // Board bits are 0/1.
    for (var i = 0; i < 36; i++) {
        board[i] * (board[i] - 1) === 0;
    }

    // Ship placement bounds and 7 cell indices.
    signal cellIdx[7];
    component boardAt[7];
    component xBits[3];
    component yBits[3];
    component xLt[3];
    component yLt[3];
    component hFit[3];
    component vFit[3];
    signal hEnd[3];
    signal vEnd[3];
    signal cx[7];
    signal cy[7];
    var shipLengths[3] = [3, 2, 2];
    var cellCursor = 0;

    for (var s = 0; s < 3; s++) {
        shipDir[s] * (shipDir[s] - 1) === 0;

        // x,y are small integers; constrain to 3 bits before comparisons so
        // a malicious witness cannot smuggle a large field element past
        // LessThan(4).
        xBits[s] = Num2Bits(3);
        xBits[s].in <== shipX[s];
        yBits[s] = Num2Bits(3);
        yBits[s].in <== shipY[s];

        xLt[s] = LessThan(4);
        xLt[s].in[0] <== shipX[s];
        xLt[s].in[1] <== 6;
        xLt[s].out === 1;

        yLt[s] = LessThan(4);
        yLt[s].in[0] <== shipY[s];
        yLt[s].in[1] <== 6;
        yLt[s].out === 1;

        var L = shipLengths[s];
        // Horizontal fit: x + (1-dir)*(L-1) < 6.
        // Vertical fit:   y + dir*(L-1) < 6.
        hEnd[s] <== shipX[s] + (1 - shipDir[s]) * (L - 1);
        hFit[s] = LessThan(4);
        hFit[s].in[0] <== hEnd[s];
        hFit[s].in[1] <== 6;
        hFit[s].out === 1;

        vEnd[s] <== shipY[s] + shipDir[s] * (L - 1);
        vFit[s] = LessThan(4);
        vFit[s].in[0] <== vEnd[s];
        vFit[s].in[1] <== 6;
        vFit[s].out === 1;

        for (var k = 0; k < L; k++) {
            // dir=0 horizontal: (x+k, y); dir=1 vertical: (x, y+k).
            cx[cellCursor] <== shipX[s] + (1 - shipDir[s]) * k;
            cy[cellCursor] <== shipY[s] + shipDir[s] * k;
            cellIdx[cellCursor] <== cy[cellCursor] * 6 + cx[cellCursor];

            boardAt[cellCursor] = BoardAt();
            boardAt[cellCursor].idx <== cellIdx[cellCursor];
            for (var j = 0; j < 36; j++) {
                boardAt[cellCursor].board[j] <== board[j];
            }
            boardAt[cellCursor].bit === 1;

            cellCursor += 1;
        }
    }

    // All 7 ship cells are distinct (non-overlapping).
    component distinct[21];
    var pairCursor = 0;
    for (var a = 0; a < 7; a++) {
        for (var b = a + 1; b < 7; b++) {
            distinct[pairCursor] = NotEqual();
            distinct[pairCursor].a <== cellIdx[a];
            distinct[pairCursor].b <== cellIdx[b];
            pairCursor += 1;
        }
    }

    // 7 distinct covered cells and exactly 7 ship bits on the board means the
    // board is exactly the union of the three ships.
    signal total[37];
    total[0] <== 0;
    for (var i = 0; i < 36; i++) {
        total[i + 1] <== total[i] + board[i];
    }
    total[36] === 7;

    // 64-leaf Poseidon Merkle tree (depth 6).
    signal leaves[64];
    component leafHash[36];
    for (var i = 0; i < 36; i++) {
        leafHash[i] = Poseidon(2);
        leafHash[i].inputs[0] <== board[i];
        leafHash[i].inputs[1] <== salts[i];
        leaves[i] <== leafHash[i].out;
    }
    for (var i = 36; i < 64; i++) {
        leaves[i] <== 0;
    }

    signal l1[32];
    component h1[32];
    for (var i = 0; i < 32; i++) {
        h1[i] = Poseidon(2);
        h1[i].inputs[0] <== leaves[2 * i];
        h1[i].inputs[1] <== leaves[2 * i + 1];
        l1[i] <== h1[i].out;
    }

    signal l2[16];
    component h2[16];
    for (var i = 0; i < 16; i++) {
        h2[i] = Poseidon(2);
        h2[i].inputs[0] <== l1[2 * i];
        h2[i].inputs[1] <== l1[2 * i + 1];
        l2[i] <== h2[i].out;
    }

    signal l3[8];
    component h3[8];
    for (var i = 0; i < 8; i++) {
        h3[i] = Poseidon(2);
        h3[i].inputs[0] <== l2[2 * i];
        h3[i].inputs[1] <== l2[2 * i + 1];
        l3[i] <== h3[i].out;
    }

    signal l4[4];
    component h4[4];
    for (var i = 0; i < 4; i++) {
        h4[i] = Poseidon(2);
        h4[i].inputs[0] <== l3[2 * i];
        h4[i].inputs[1] <== l3[2 * i + 1];
        l4[i] <== h4[i].out;
    }

    signal l5[2];
    component h5[2];
    for (var i = 0; i < 2; i++) {
        h5[i] = Poseidon(2);
        h5[i].inputs[0] <== l4[2 * i];
        h5[i].inputs[1] <== l4[2 * i + 1];
        l5[i] <== h5[i].out;
    }

    component top = Poseidon(2);
    top.inputs[0] <== l5[0];
    top.inputs[1] <== l5[1];
    root <== top.out;
}

component main {public [matchId, addressHash]} = Fleet();
