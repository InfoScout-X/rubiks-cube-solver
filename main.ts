// Rubik's Cube solver entry point.
//
// For every instance directory under the input dir, reads cube.txt
// (a 54-letter facelet string) and writes solution.txt under the output
// dir: the shortest solution the search finds, as space-separated moves.
//
// The search is charged in counted nodes, never in wall-clock time, so
// two runs write byte-identical output. One node budget is shared by the
// whole set: each cube gets an equal share of whatever is left, a cube
// that reaches 18 moves or fewer hands its remainder to the cubes after
// it, and a cube that finds nothing gets a few fixed-size retries instead
// of being left unsolved.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isSolvedCube, moveName, parseFacelets, solveCube } from './solver.mjs';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Nodes for the whole set. At the measured search rate this is roughly a
// third of the 60 s wall clock, leaving headroom for a slower machine.
const TOTAL_NODE_BUDGET = 120_000_000;
const GOOD_ENOUGH_LENGTH = 18;
const RETRY_NODE_BUDGET = 10_000_000;
const MAX_RETRIES = 3;

function readCube(id) {
  const text = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const cube = parseFacelets(text);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  return cube;
}

function solveOne(cube, budget) {
  if (isSolvedCube(cube)) return { moves: [], nodes: 0 };
  let outcome = solveCube(cube, budget, GOOD_ENOUGH_LENGTH);
  for (let attempt = 0; outcome.moves === null && attempt < MAX_RETRIES; attempt++) {
    outcome = solveCube(cube, RETRY_NODE_BUDGET, GOOD_ENOUGH_LENGTH);
  }
  return outcome;
}

function writeSolution(id, moveNumbers) {
  const dir = join(OUTPUT_DIR, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'solution.txt'), moveNumbers.map(moveName).join(' ') + '\n');
}

const instanceIds = readdirSync(INPUT_DIR).sort();
let nodesLeft = TOTAL_NODE_BUDGET;
instanceIds.forEach((id, index) => {
  const cube = readCube(id);
  const share = Math.floor(nodesLeft / (instanceIds.length - index));
  const outcome = solveOne(cube, share);
  nodesLeft = Math.max(0, nodesLeft - outcome.nodes);
  writeSolution(id, outcome.moves === null ? [] : outcome.moves);
});
