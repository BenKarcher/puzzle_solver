/**
 * Integer expressions typed into rule group values (e.g. `2*x+3`).
 *
 * Expressions are parsed and re-emitted as MiniZinc rather than pasted into the
 * model, so user text can never break (or inject into) the compiled model and
 * variable names never clash with MiniZinc identifiers.
 *
 * Grammar:
 *   expr    := term (('+' | '-') term)*
 *   term    := unary (('*' | '/' | 'div' | '%' | 'mod') unary)*
 *   unary   := ('-' | '+') unary | power
 *   power   := primary ('^' unary)?
 *   primary := INT | NAME | FUNC '(' expr (',' expr)* ')' | '(' expr ')'
 */

/** Functions usable in expressions: name → [min args, max args] */
const FUNCTIONS: Record<string, [number, number]> = {
	abs: [1, 1],
	min: [2, Infinity],
	max: [2, Infinity],
	pow: [2, 2]
};

/** Words that cannot be used as variable names */
export const RESERVED_NAMES = new Set([...Object.keys(FUNCTIONS), 'div', 'mod']);

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** True when `name` can be used as a free-variable name inside expressions */
export function isValidVariableName(name: string): boolean {
	return NAME_RE.test(name) && !RESERVED_NAMES.has(name);
}

/** Turn arbitrary text into the closest valid variable name */
export function sanitizeVariableName(raw: string): string {
	let name = raw.trim().replace(/[^A-Za-z0-9_]/g, '_');
	if (name === '') name = 'x';
	if (/^[0-9]/.test(name)) name = `_${name}`;
	if (RESERVED_NAMES.has(name)) name = `${name}_`;
	return name;
}

type Token =
	| { type: 'int'; text: string; pos: number }
	| { type: 'name'; text: string; pos: number }
	| { type: 'op'; text: string; pos: number };

const OP_CHARS = '+-*/%^(),';

function tokenize(src: string): Token[] {
	const tokens: Token[] = [];
	let i = 0;
	while (i < src.length) {
		const ch = src[i];
		if (/\s/.test(ch)) {
			i++;
		} else if (/[0-9]/.test(ch)) {
			let j = i;
			while (j < src.length && /[0-9]/.test(src[j])) j++;
			tokens.push({ type: 'int', text: src.slice(i, j), pos: i });
			i = j;
		} else if (/[A-Za-z_]/.test(ch)) {
			let j = i;
			while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
			tokens.push({ type: 'name', text: src.slice(i, j), pos: i });
			i = j;
		} else if (OP_CHARS.includes(ch)) {
			tokens.push({ type: 'op', text: ch, pos: i });
			i++;
		} else {
			throw new ExpressionError(`Unexpected character "${ch}"`);
		}
	}
	return tokens;
}

export class ExpressionError extends Error {}

/** Maps a variable name to its MiniZinc expression, or undefined when unknown */
export type NameResolver = (name: string) => string | undefined;

class Parser {
	private pos = 0;
	constructor(
		private tokens: Token[],
		private resolve: NameResolver
	) {}

	private peek(): Token | undefined {
		return this.tokens[this.pos];
	}

	private isOp(text: string): boolean {
		const t = this.peek();
		return t?.type === 'op' && t.text === text;
	}

	private isWord(text: string): boolean {
		const t = this.peek();
		return t?.type === 'name' && t.text === text;
	}

	private expectOp(text: string): void {
		if (!this.isOp(text)) {
			const t = this.peek();
			throw new ExpressionError(t ? `Expected "${text}" but found "${t.text}"` : `Expected "${text}"`);
		}
		this.pos++;
	}

	atEnd(): boolean {
		return this.pos >= this.tokens.length;
	}

	/** True when the next token is a top-level comma (consumed) */
	takeComma(): boolean {
		if (this.isOp(',')) {
			this.pos++;
			return true;
		}
		return false;
	}

	expr(): string {
		let left = this.term();
		while (this.isOp('+') || this.isOp('-')) {
			const op = this.tokens[this.pos++].text;
			left = `(${left} ${op} ${this.term()})`;
		}
		return left;
	}

	private term(): string {
		let left = this.unary();
		for (;;) {
			let op: string | null = null;
			if (this.isOp('*')) op = '*';
			else if (this.isOp('/') || this.isWord('div')) op = 'div';
			else if (this.isOp('%') || this.isWord('mod')) op = 'mod';
			if (!op) break;
			this.pos++;
			left = `(${left} ${op} ${this.unary()})`;
		}
		return left;
	}

	private unary(): string {
		if (this.isOp('-')) {
			this.pos++;
			return `(-${this.unary()})`;
		}
		if (this.isOp('+')) {
			this.pos++;
			return this.unary();
		}
		return this.power();
	}

	private power(): string {
		const base = this.primary();
		if (this.isOp('^')) {
			this.pos++;
			return `pow(${base}, ${this.unary()})`;
		}
		return base;
	}

	private primary(): string {
		const t = this.peek();
		if (!t) throw new ExpressionError('Expression is incomplete');
		if (t.type === 'int') {
			this.pos++;
			return String(parseInt(t.text, 10));
		}
		if (t.type === 'op' && t.text === '(') {
			this.pos++;
			const inner = this.expr();
			this.expectOp(')');
			return inner;
		}
		if (t.type === 'name') {
			this.pos++;
			const arity = FUNCTIONS[t.text];
			if (arity) {
				this.expectOp('(');
				const args = [this.expr()];
				while (this.takeComma()) args.push(this.expr());
				this.expectOp(')');
				if (args.length < arity[0] || args.length > arity[1]) {
					throw new ExpressionError(`${t.text}() takes ${arity[0]}${arity[1] > arity[0] ? ' or more' : ''} argument(s)`);
				}
				if (t.text === 'min' || t.text === 'max') return `${t.text}([${args.join(', ')}])`;
				return `${t.text}(${args.join(', ')})`;
			}
			if (t.text === 'div' || t.text === 'mod') {
				throw new ExpressionError(`"${t.text}" needs a value on both sides`);
			}
			const resolved = this.resolve(t.text);
			if (resolved === undefined) throw new ExpressionError(`Unknown variable "${t.text}"`);
			return resolved;
		}
		throw new ExpressionError(`Unexpected "${t.text}"`);
	}
}

export type ParseResult = { ok: true; mzn: string } | { ok: false; error: string };

/** Parse one integer expression into MiniZinc */
export function parseIntExpr(src: string, resolve: NameResolver): ParseResult {
	try {
		const parser = new Parser(tokenize(src), resolve);
		const mzn = parser.expr();
		if (!parser.atEnd()) throw new ExpressionError('Unexpected text after the expression');
		return { ok: true, mzn };
	} catch (e) {
		if (e instanceof ExpressionError) return { ok: false, error: e.message };
		throw e;
	}
}

/** Parse a comma-separated list of integer expressions into a MiniZinc array literal */
export function parseExprArray(src: string, resolve: NameResolver): ParseResult {
	try {
		const parser = new Parser(tokenize(src), resolve);
		if (parser.atEnd()) throw new ExpressionError('List is empty');
		const items = [parser.expr()];
		while (parser.takeComma()) items.push(parser.expr());
		if (!parser.atEnd()) throw new ExpressionError('Expected "," between values');
		return { ok: true, mzn: `[${items.join(', ')}]` };
	} catch (e) {
		if (e instanceof ExpressionError) return { ok: false, error: e.message };
		throw e;
	}
}

/**
 * Parse a constant integer list such as `1, 3, 5` or `1..4, 8` (ranges are
 * inclusive) into a MiniZinc array literal.
 */
export function parseConstArray(src: string): ParseResult {
	const parts = src.split(',').map((p) => p.trim());
	if (parts.length === 0 || parts.every((p) => p === '')) return { ok: false, error: 'List is empty' };
	const out: number[] = [];
	for (const part of parts) {
		const range = part.match(/^(-?\d+)\s*\.\.\s*(-?\d+)$/);
		if (range) {
			const lo = parseInt(range[1], 10);
			const hi = parseInt(range[2], 10);
			if (hi < lo) return { ok: false, error: `Range "${part}" is backwards` };
			if (hi - lo > 10000) return { ok: false, error: `Range "${part}" is too large` };
			for (let i = lo; i <= hi; i++) out.push(i);
		} else if (/^-?\d+$/.test(part)) {
			out.push(parseInt(part, 10));
		} else {
			return { ok: false, error: part === '' ? 'Missing value between commas' : `"${part}" is not a whole number` };
		}
	}
	return { ok: true, mzn: `[${out.join(', ')}]` };
}

/** Rename a variable inside expression text, leaving everything else untouched */
export function renameInExpression(src: string, oldName: string, newName: string): string {
	return src.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (word) => (word === oldName ? newName : word));
}
