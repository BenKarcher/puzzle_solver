import { describe, it, expect } from 'vitest';
import * as MiniZinc from 'minizinc';
import type { SolutionMessage } from 'minizinc';
import { getAllLoadedRules } from '$lib/rules/registry';
import { compilePuzzle, compilePuzzleForCheck } from '$lib/solver/compiler';
import { buildVariableSpaces, initUnknowns, harvestSolution, buildCandidateResult } from '$lib/solver/variable-spaces';
import { createBlankPuzzle, createVariableInstance, resizePuzzle } from '$lib/model/defaults';
import { createVarGrid, scalarResolver } from '$lib/model/variables';
import { syncEffectiveGlobalRules } from '$lib/model/migrate';
import {
	isValidVariableName,
	parseConstArray,
	parseExprArray,
	parseIntExpr,
	renameInExpression,
	sanitizeVariableName
} from '$lib/model/expressions';
import { compileGroupValue, parseValueInput } from '$lib/model/groupValues';
import type { PuzzleState, RuleInstance } from '$lib/model/types';

let mzReady = false;
async function initMZ() {
	if (mzReady) return;
	await MiniZinc.init({
		workerURL: `${location.origin}/minizinc-worker.js`,
		wasmURL: `${location.origin}/minizinc.wasm`,
		dataURL: `${location.origin}/minizinc.data`
	});
	mzReady = true;
}

async function allSolutions(model: string): Promise<Record<string, unknown>[]> {
	await initMZ();
	const out: Record<string, unknown>[] = [];
	const m = new MiniZinc.Model();
	m.addFile('puzzle.mzn', model);
	const progress = m.solve({ options: { solver: 'chuffed', 'all-solutions': true } });
	progress.on('solution', (e: SolutionMessage) => {
		out.push(e.output.json as Record<string, unknown>);
	});
	await progress;
	return out;
}

// ── Expressions ───────────────────────────────────────────────────────────────

describe('value expressions', () => {
	const resolve = (name: string) => ({ x: 'scalar[1,1]', y: 'scalar_2[1,1]' })[name];

	it('translates arithmetic into MiniZinc', () => {
		expect(parseIntExpr('2*x+3', resolve)).toEqual({ ok: true, mzn: '((2 * scalar[1,1]) + 3)' });
		expect(parseIntExpr('7', resolve)).toEqual({ ok: true, mzn: '7' });
		expect(parseIntExpr('-x', resolve)).toEqual({ ok: true, mzn: '(-scalar[1,1])' });
		expect(parseIntExpr('x / 2 % 3', resolve)).toEqual({
			ok: true,
			mzn: '((scalar[1,1] div 2) mod 3)'
		});
		expect(parseIntExpr('x div y', resolve)).toEqual({
			ok: true,
			mzn: '(scalar[1,1] div scalar_2[1,1])'
		});
		expect(parseIntExpr('x^2', resolve)).toEqual({ ok: true, mzn: 'pow(scalar[1,1], 2)' });
		expect(parseIntExpr('max(x, y, 3) - abs(y)', resolve)).toEqual({
			ok: true,
			mzn: '(max([scalar[1,1], scalar_2[1,1], 3]) - abs(scalar_2[1,1]))'
		});
	});

	it('keeps the usual precedence', () => {
		expect(parseIntExpr('1+2*3', resolve)).toEqual({ ok: true, mzn: '(1 + (2 * 3))' });
		expect(parseIntExpr('(1+2)*3', resolve)).toEqual({ ok: true, mzn: '((1 + 2) * 3)' });
		expect(parseIntExpr('10-2-3', resolve)).toEqual({ ok: true, mzn: '((10 - 2) - 3)' });
	});

	it('rejects anything it does not understand', () => {
		for (const bad of ['', 'q', '2*', 'x y', '(x', 'x)', 'x; solve', 'abs()', 'pow(x)', '1.5', 'x = 2', 'div']) {
			expect(parseIntExpr(bad, resolve).ok, bad).toBe(false);
		}
		expect(parseIntExpr('2*q', resolve)).toEqual({ ok: false, error: 'Unknown variable "q"' });
	});

	it('parses lists', () => {
		expect(parseExprArray('x, x+1, 9', resolve)).toEqual({
			ok: true,
			mzn: '[scalar[1,1], (scalar[1,1] + 1), 9]'
		});
		expect(parseExprArray('max(x, y), 2', resolve)).toEqual({
			ok: true,
			mzn: '[max([scalar[1,1], scalar_2[1,1]]), 2]'
		});
		expect(parseExprArray('', resolve).ok).toBe(false);
		expect(parseExprArray('1,,2', resolve).ok).toBe(false);
		expect(parseConstArray('1, 3, 5')).toEqual({ ok: true, mzn: '[1, 3, 5]' });
		expect(parseConstArray('1..4, -2')).toEqual({ ok: true, mzn: '[1, 2, 3, 4, -2]' });
		expect(parseConstArray('1, x').ok).toBe(false);
		expect(parseConstArray('4..1').ok).toBe(false);
		expect(parseConstArray('').ok).toBe(false);
	});

	it('compiles each value type', () => {
		expect(compileGroupValue('int', 12, resolve)).toEqual({ ok: true, mzn: '12' });
		expect(compileGroupValue('int', '2*x', resolve).ok).toBe(false);
		expect(compileGroupValue('int_expr', 12, resolve)).toEqual({ ok: true, mzn: '12' });
		expect(compileGroupValue('int_expr', 'x+1', resolve)).toEqual({ ok: true, mzn: '(scalar[1,1] + 1)' });
		expect(compileGroupValue('array', 4, resolve)).toEqual({ ok: true, mzn: '[4]' });
		expect(compileGroupValue('array', '1..3', resolve)).toEqual({ ok: true, mzn: '[1, 2, 3]' });
		expect(compileGroupValue('array', 'x', resolve).ok).toBe(false);
		expect(compileGroupValue('array_expr', 'x, 2', resolve)).toEqual({ ok: true, mzn: '[scalar[1,1], 2]' });
		expect(compileGroupValue('int_expr', null, resolve).ok).toBe(false);
	});

	it('stores whole numbers as numbers and the rest as text', () => {
		expect(parseValueInput('int', ' 12 ')).toBe(12);
		expect(parseValueInput('int', 'abc')).toBeNull();
		expect(parseValueInput('int_expr', '12')).toBe(12);
		expect(parseValueInput('int_expr', ' 2*x ')).toBe('2*x');
		expect(parseValueInput('array_expr', '')).toBeNull();
	});

	it('validates and renames variable names', () => {
		expect(isValidVariableName('x')).toBe(true);
		expect(isValidVariableName('total_2')).toBe(true);
		expect(isValidVariableName('2x')).toBe(false);
		expect(isValidVariableName('max')).toBe(false);
		expect(sanitizeVariableName('my var')).toBe('my_var');
		expect(sanitizeVariableName('2x')).toBe('_2x');
		expect(sanitizeVariableName('mod')).toBe('mod_');
		expect(renameInExpression('2*x + xx - max(x, y)', 'x', 'n')).toBe('2*n + xx - max(n, y)');
	});
});

// ── Free variables in a puzzle ────────────────────────────────────────────────

/**
 * 1×3 grid of digits 1..9 plus free variables x, y in 1..9:
 *   cell 1 = 2*x + 3
 *   x + y = 7
 *   cell 3 is one of {x, y + 5}
 *   cells 1..3 form a killer cage summing to 3*x + 9
 */
function buildPuzzle(): { puzzle: PuzzleState; ids: { digits: string; x: string; y: string } } {
	const p = createBlankPuzzle(1, 3);
	const digits = createVariableInstance('number', 'Digits');
	const x = createVariableInstance('scalar', 'x');
	const y = createVariableInstance('scalar', 'y');
	p.variables = [digits, x, y];
	p.varData = {
		[digits.id]: createVarGrid('number', 1, 3),
		[x.id]: createVarGrid('scalar', 1, 3),
		[y.id]: createVarGrid('scalar', 1, 3)
	};
	const rule = (ruleId: string, groups: RuleInstance['groups']): RuleInstance => ({
		ruleId,
		id: ruleId,
		groups,
		bindings: []
	});
	p.localRules = [
		rule('cell-equals-expression', [{ cells: [{ row: 0, col: 0 }], value: '2*x+3' }]),
		rule('expression-equals', [
			{ cells: [], value: 'x + y' },
			{ cells: [], value: 7 }
		]),
		rule('cell-in-values', [{ cells: [{ row: 0, col: 2 }], value: 'x, y+5' }]),
		rule('killer-cage', [
			{ cells: [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }], value: '3*x + 9' }
		])
	];
	syncEffectiveGlobalRules(p);
	return { puzzle: p, ids: { digits: digits.id, x: x.id, y: y.id } };
}

/** Brute-force reference for buildPuzzle(): every (cells, x, y) that satisfies the rules */
function expectedSolutions(): string[] {
	const out: string[] = [];
	for (let x = 1; x <= 9; x++)
		for (let y = 1; y <= 9; y++)
			for (let a = 1; a <= 9; a++)
				for (let b = 1; b <= 9; b++)
					for (let c = 1; c <= 9; c++) {
						if (a !== 2 * x + 3) continue;
						if (x + y !== 7) continue;
						if (c !== x && c !== y + 5) continue;
						if (a + b + c !== 3 * x + 9) continue;
						if (a === b || b === c || a === c) continue;
						out.push([a, b, c, x, y].join(','));
					}
	return out.sort();
}

describe('free variables', () => {
	const rules = getAllLoadedRules();
	const { puzzle, ids } = buildPuzzle();
	const model = compilePuzzle(puzzle, rules);

	it('stores one value per variable, whatever the grid size', () => {
		expect(puzzle.varData[ids.x].scalar).toHaveLength(1);
		expect(puzzle.varData[ids.x].scalar![0]).toHaveLength(1);
		const resized = resizePuzzle(puzzle, 4, 5);
		expect(resized.varData[ids.x].scalar).toHaveLength(1);
		expect(resized.varData[ids.x].scalar![0]).toHaveLength(1);
		expect(resized.varData[ids.digits].cells).toHaveLength(4);
	});

	it('compiles variables and expressions', () => {
		expect(model).toContain('array[1..1, 1..1] of var 1..9: scalar; % free variable x');
		expect(model).toContain('array[1..1, 1..1] of var 1..9: scalar_2; % free variable y');
		expect(model).toContain('constraint cell_equals_expression([digits[1,1]], ((2 * scalar[1,1]) + 3));');
		expect(model).toContain('constraint expression_equals((scalar[1,1] + scalar_2[1,1]), 7);');
		expect(model).toContain('constraint cell_in_values([digits[1,3]], [scalar[1,1], (scalar_2[1,1] + 5)]);');
		expect(model).toContain(
			'constraint killer_cage([digits[1,1], digits[1,2], digits[1,3]], ((3 * scalar[1,1]) + 9));'
		);
		expect(scalarResolver(puzzle)('y')).toBe('scalar_2[1,1]');
		expect(scalarResolver(puzzle)('z')).toBeUndefined();
	});

	it('skips a rule whose expression is invalid instead of breaking the model', () => {
		const { puzzle: broken } = buildPuzzle();
		broken.localRules[0].groups[0].value = '2*q+3';
		const m = compilePuzzle(broken, rules);
		expect(m).not.toContain('constraint cell_equals_expression(');
		expect(m).toContain('constraint expression_equals(');
	});

	it('finds exactly the brute-force solutions', async () => {
		const sols = await allSolutions(model);
		const got = sols
			.map((s) => {
				const d = (s.digits as number[][])[0];
				return [...d, (s.scalar as number[][])[0][0], (s.scalar_2 as number[][])[0][0]].join(',');
			})
			.sort();
		const want = expectedSolutions();
		expect(want.length).toBeGreaterThan(0);
		expect([...new Set(got)]).toEqual(want);
	});

	it('reports candidates for variables like for cells', async () => {
		const sols = await allSolutions(model);
		const spaces = buildVariableSpaces(puzzle);
		const { possibles } = initUnknowns(spaces);
		for (const s of sols) harvestSolution(spaces, possibles, s);
		const result = buildCandidateResult(spaces, possibles);
		const xs = [...new Set(expectedSolutions().map((s) => Number(s.split(',')[3])))].sort((a, b) => a - b);
		expect(result.grids.scalar).toEqual([[xs]]);
	});

	it('respects a given value and checks entries', async () => {
		const { puzzle: given, ids: gIds } = buildPuzzle();
		const want = expectedSolutions();
		const x0 = Number(want[0].split(',')[3]);
		const slot = given.varData[gIds.x].scalar![0][0];
		slot.value = x0;
		slot.isGiven = true;
		expect(compilePuzzle(given, rules)).toContain(`constraint scalar[1,1] = ${x0};`);
		const sols = await allSolutions(compilePuzzle(given, rules));
		expect(sols.length).toBeGreaterThan(0);
		for (const s of sols) expect((s.scalar as number[][])[0][0]).toBe(x0);

		// A value no solution uses makes the check model unsatisfiable
		const impossible = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(
			(v) => !want.some((s) => Number(s.split(',')[3]) === v)
		)!;
		slot.value = impossible;
		slot.isGiven = false;
		expect(await allSolutions(compilePuzzleForCheck(given, rules))).toHaveLength(0);
	});
});
