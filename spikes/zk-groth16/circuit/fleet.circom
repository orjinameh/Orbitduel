pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/comparators.circom";

// One cell of a ship of length L anchored at (x,y); dir=0 horizontal, dir=1 vertical.
template ShipCell(L) {
    signal input x;
    signal input y;
    signal input dir;
    signal input cx;
    signal input cy;
    signal output on;

    component eqY = IsEqual();
    eqY.in[0] <== cy;
    eqY.in[1] <== y;

    component eqX[L];
    signal hAcc[L + 1];
    hAcc[0] <== 0;
    for (var k = 0; k < L; k++) {
        eqX[k] = IsEqual();
        eqX[k].in[0] <== cx;
        eqX[k].in[1] <== x + k;
        hAcc[k + 1] <== hAcc[k] + eqX[k].out;
    }

    component eqX0 = IsEqual();
    eqX0.in[0] <== cx;
    eqX0.in[1] <== x;

    component eqYk[L];
    signal vAcc[L + 1];
    vAcc[0] <== 0;
    for (var k = 0; k < L; k++) {
        eqYk[k] = IsEqual();
        eqYk[k].in[0] <== cy;
        eqYk[k].in[1] <== y + k;
        vAcc[k + 1] <== vAcc[k] + eqYk[k].out;
    }

    signal h;
    signal v;
    h <== eqY.out * hAcc[L];
    v <== eqX0.out * vAcc[L];

    signal dh;
    signal dv;
    dh <== dir * h;
    dv <== dir * v;
    on <== h - dh + dv;
}

// Proves: private 6x6 board + salt open to `commitment` (public), and the board
// is a legal 3/2/2 fleet (one length-3 ship, two length-2 ships, straight,
// in bounds, non-overlapping). Only `commitment` is public.
template Fleet() {
    signal input board[36];
    signal input salt;
    // private witness hints: ship placements (lengths 3,2,2)
    signal input shipX[3];
    signal input shipY[3];
    signal input shipDir[3];
    signal output commitment;

    for (var i = 0; i < 36; i++) {
        board[i] * (board[i] - 1) === 0;
    }

    for (var s = 0; s < 3; s++) {
        shipDir[s] * (shipDir[s] - 1) === 0;
    }
    // coordinates must be in the 6x6 grid
    component xLt[3];
    component yLt[3];
    for (var s = 0; s < 3; s++) {
        xLt[s] = LessThan(4);
        xLt[s].in[0] <== shipX[s];
        xLt[s].in[1] <== 6;
        xLt[s].out === 1;
        yLt[s] = LessThan(4);
        yLt[s].in[0] <== shipY[s];
        yLt[s].in[1] <== 6;
        yLt[s].out === 1;
    }

    component ship0[36];
    component ship1[36];
    component ship2[36];
    signal covered[36];
    signal total[37];
    total[0] <== 0;

    for (var cy = 0; cy < 6; cy++) {
        for (var cx = 0; cx < 6; cx++) {
            var idx = cy * 6 + cx;
            ship0[idx] = ShipCell(3);
            ship0[idx].x <== shipX[0];
            ship0[idx].y <== shipY[0];
            ship0[idx].dir <== shipDir[0];
            ship0[idx].cx <== cx;
            ship0[idx].cy <== cy;

            ship1[idx] = ShipCell(2);
            ship1[idx].x <== shipX[1];
            ship1[idx].y <== shipY[1];
            ship1[idx].dir <== shipDir[1];
            ship1[idx].cx <== cx;
            ship1[idx].cy <== cy;

            ship2[idx] = ShipCell(2);
            ship2[idx].x <== shipX[2];
            ship2[idx].y <== shipY[2];
            ship2[idx].dir <== shipDir[2];
            ship2[idx].cx <== cx;
            ship2[idx].cy <== cy;

            covered[idx] <== ship0[idx].on + ship1[idx].on + ship2[idx].on;
            // no overlap and exact board match (sum is 0/1 because board is boolean)
            board[idx] === covered[idx];
            total[idx + 1] <== total[idx] + board[idx];
        }
    }
    total[36] === 7;

    // Poseidon chain commitment over salt and all 36 board bits
    component h[36];
    h[0] = Poseidon(2);
    h[0].inputs[0] <== salt;
    h[0].inputs[1] <== board[0];
    for (var i = 1; i < 36; i++) {
        h[i] = Poseidon(2);
        h[i].inputs[0] <== h[i - 1].out;
        h[i].inputs[1] <== board[i];
    }
    commitment <== h[35].out;
}

component main = Fleet();
