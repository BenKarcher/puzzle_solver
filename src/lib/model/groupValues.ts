import type { GroupValueType, PuzzleState, RuleGroupConfig } from './types';
import {
	parseConstArray,
	parseExprArray,
	parseIntExpr,
	type NameResolver,
	type ParseResult
} from './expressions';
import { scalarResolver } from './variables';

/** A group's value type ('int' when the config does not say) */
export function valueTypeOf(cfg: Pick<RuleGroupConfig, 'valueType'> | undefined): GroupValueType {
	return cfg?.valueType ?? 'int';
}

/** MiniZinc parameter type a predicate receives for each value type */
export const VALUE_MZN_TYPE: Record<GroupValueType, string> = {
	int: 'int',
	int_expr: 'var int',
	array: 'array[int] of int',
	array_expr: 'array[int] of var int'
};

export const VALUE_TYPE_LABEL: Record<GroupValueType, string> = {
	int: 'Whole number',
	int_expr: 'Expression',
	array: 'List of numbers',
	array_expr: 'List of expressions'
};

/** Compile a stored group value into the MiniZinc argument for its type */
export function compileGroupValue(
	type: GroupValueType,
	value: number | string | null,
	resolve: NameResolver
): ParseResult {
	if (value === null || value === '') return { ok: false, error: 'No value' };

	if (typeof value === 'number') {
		if (!Number.isInteger(value)) return { ok: false, error: 'Not a whole number' };
		return { ok: true, mzn: type === 'array' || type === 'array_expr' ? `[${value}]` : String(value) };
	}

	switch (type) {
		case 'int': {
			const text = value.trim();
			if (!/^-?\d+$/.test(text)) return { ok: false, error: 'Not a whole number' };
			return { ok: true, mzn: String(parseInt(text, 10)) };
		}
		case 'int_expr':
			return parseIntExpr(value, resolve);
		case 'array':
			return parseConstArray(value);
		case 'array_expr':
			return parseExprArray(value, resolve);
	}
}

/** Problem with a group's value (shown in the rule editor), or null when it compiles */
export function groupValueError(
	puzzle: PuzzleState,
	cfg: RuleGroupConfig,
	value: number | string | null
): string | null {
	if (!cfg.hasValue) return null;
	const res = compileGroupValue(valueTypeOf(cfg), value, scalarResolver(puzzle));
	return res.ok ? null : res.error;
}

/**
 * Convert text typed into a value field to the stored value: whole numbers are
 * stored as numbers, everything else (expressions, lists) as trimmed text.
 */
export function parseValueInput(type: GroupValueType, text: string): number | string | null {
	const trimmed = text.trim();
	if (trimmed === '') return null;
	if (/^-?\d+$/.test(trimmed)) return parseInt(trimmed, 10);
	if (type === 'int') return null;
	return trimmed;
}
