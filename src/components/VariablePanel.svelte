<script lang="ts">
	import { puzzleStore } from '$lib/state/puzzle.svelte';
	import { ui } from '$lib/state/ui.svelte';
	import { scalarVariables } from '$lib/model/variables';
	import type { VariableInstance } from '$lib/model/types';

	/** Side bar listing the puzzle's free variables, each with a cell-like value square. */

	const vars = $derived(scalarVariables(puzzleStore.puzzle));
	const visible = $derived(
		vars.length > 0 && (ui.mode === 'grid-setup' || ui.mode === 'setting' || ui.mode === 'solving')
	);

	/** Variable whose square is being typed into */
	let editingId = $state<string | null>(null);
	/** Variable whose last entry was rejected (out of range / not a number) */
	let rejectedId = $state<string | null>(null);

	function stateOf(v: VariableInstance) {
		return puzzleStore.getScalarVar(v.id);
	}

	function readOnly(v: VariableInstance): boolean {
		if (ui.mode === 'grid-setup') return true;
		// Givens are fixed while solving, exactly like grid cells
		return ui.mode === 'solving' && stateOf(v)?.isGiven === true;
	}

	function commit(v: VariableInstance, input: HTMLInputElement): void {
		const s = stateOf(v);
		const text = input.value.trim();
		const current = s?.value === null || s?.value === undefined ? '' : String(s.value);
		if (text === current) return;
		if (text === '') {
			puzzleStore.setScalarVar(v.id, null, false);
			return;
		}
		const num = /^-?\d+$/.test(text) ? parseInt(text, 10) : NaN;
		const min = v.min ?? 1;
		const max = v.max ?? 9;
		if (isNaN(num) || num < min || num > max) {
			input.value = current;
			rejectedId = v.id;
			setTimeout(() => {
				if (rejectedId === v.id) rejectedId = null;
			}, 1200);
			return;
		}
		puzzleStore.setScalarVar(v.id, num, ui.mode === 'setting');
	}

	function onKeyDown(e: KeyboardEvent, v: VariableInstance): void {
		const input = e.target as HTMLInputElement;
		if (e.key === 'Enter') {
			input.blur();
		} else if (e.key === 'Escape') {
			const s = stateOf(v);
			input.value = s?.value === null || s?.value === undefined ? '' : String(s.value);
			input.blur();
		}
	}

	/** Candidates fit a positional grid (like a cell's pencil marks) up to this many values */
	const MAX_GRID_VALUES = 25;

	function domainSize(v: VariableInstance): number {
		return (v.max ?? 9) - (v.min ?? 1) + 1;
	}

	function markGridN(v: VariableInstance): number {
		return Math.ceil(Math.sqrt(domainSize(v)));
	}

	/** One entry per grid position: the value when it is a candidate, null otherwise */
	function markGrid(v: VariableInstance, marks: number[]): (number | null)[] {
		const n = markGridN(v);
		const min = v.min ?? 1;
		const set = new Set(marks);
		return Array.from({ length: n * n }, (_, i) => (set.has(min + i) ? min + i : null));
	}

	function fontSizeFor(text: string): number {
		return text.length <= 2 ? 24 : text.length === 3 ? 18 : text.length === 4 ? 14 : 11;
	}
</script>

{#if visible}
	<aside class="variable-panel" aria-label="Variables">
		<h3>Variables</h3>
		{#each vars as v (v.id)}
			{@const s = stateOf(v)}
			{@const value = s?.value === null || s?.value === undefined ? '' : String(s.value)}
			{@const marks = s?.marks ?? []}
			{@const showMarks = value === '' && marks.length > 0 && editingId !== v.id}
			<div class="var-row">
				<span class="var-name" title="{v.name}: {v.min ?? 1} to {v.max ?? 9}">{v.name}</span>
				<div class="square" class:rejected={rejectedId === v.id} class:locked={readOnly(v)}>
					<input
						type="text"
						inputmode="numeric"
						autocomplete="off"
						aria-label="Value of {v.name} ({v.min ?? 1} to {v.max ?? 9})"
						class:given={s?.isGiven === true}
						style="font-size: {fontSizeFor(value)}px"
						{value}
						readonly={readOnly(v)}
						onfocus={(e) => {
							editingId = v.id;
							(e.target as HTMLInputElement).select();
						}}
						onblur={(e) => {
							editingId = null;
							commit(v, e.target as HTMLInputElement);
						}}
						onkeydown={(e) => onKeyDown(e, v)}
					/>
					{#if showMarks}
						{#if domainSize(v) <= MAX_GRID_VALUES}
							<div
								class="marks-grid"
								style="grid-template-columns: repeat({markGridN(v)}, 1fr); font-size: {Math.min(11, 32 / markGridN(v))}px"
							>
								{#each markGrid(v, marks) as m}
									<span>{m ?? ''}</span>
								{/each}
							</div>
						{:else}
							<div class="marks-list" title={marks.join(', ')}>{marks.join(' ')}</div>
						{/if}
					{/if}
				</div>
				<span class="var-range">{v.min ?? 1}–{v.max ?? 9}</span>
			</div>
		{/each}
	</aside>
{/if}

<style>
	.variable-panel {
		flex-shrink: 0;
		min-width: 130px;
		max-width: 240px;
		padding: 12px 10px;
		background: #fafafa;
		border-left: 1px solid #e0e0e0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	h3 {
		margin: 0 0 2px;
		font-size: 11px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #888;
	}

	.var-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.var-name {
		flex: 1;
		min-width: 0;
		text-align: right;
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 14px;
		color: #333;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.var-range {
		width: 34px;
		flex-shrink: 0;
		font-size: 10px;
		color: #aaa;
		white-space: nowrap;
	}

	/* Looks like one grid cell */
	.square {
		position: relative;
		width: 44px;
		height: 44px;
		flex-shrink: 0;
		background: white;
		border: 1.5px solid #333;
		box-sizing: border-box;
	}

	.square:focus-within {
		outline: 2px solid #4287f5;
		outline-offset: 1px;
	}

	.square.rejected {
		border-color: #d32f2f;
		background: #fdecea;
	}

	.square.locked {
		background: #f6f6f6;
	}

	.square input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		padding: 0;
		border: none;
		background: transparent;
		text-align: center;
		font-family: sans-serif;
		color: #5555cc; /* solve entry, same as grid cells */
		outline: none;
		box-sizing: border-box;
	}

	.square input.given {
		color: #000;
		font-weight: bold;
	}

	.square.locked input {
		cursor: default;
	}

	.marks-grid,
	.marks-list {
		position: absolute;
		inset: 2px;
		pointer-events: none;
		color: #888;
	}

	.marks-grid {
		display: grid;
		align-items: center;
		justify-items: center;
		line-height: 1;
	}

	.marks-list {
		font-size: 8px;
		line-height: 1.15;
		text-align: center;
		overflow: hidden;
		word-spacing: 1px;
	}
</style>
