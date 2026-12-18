<script lang="ts">
	import { puzzleStore } from '$lib/state/puzzle.svelte';
	import { ui } from '$lib/state/ui.svelte';
	import { bindableOccurrences, defaultBindings, scalarVariables } from '$lib/model/variables';
	import { groupValueError, parseValueInput, valueTypeOf } from '$lib/model/groupValues';
	import type { GroupValueType, RuleConfig, RuleGroup, RuleInstance, VarKind } from '$lib/model/types';

	interface Props {
		instance: RuleInstance;
		config: RuleConfig;
	}

	let { instance, config }: Props = $props();

	let firstValueInput = $state<HTMLInputElement | null>(null);

	$effect(() => {
		if (
			ui.pendingValueFocus === instance.id &&
			firstValueInput &&
			config.groups?.[0]?.hasValue
		) {
			firstValueInput.focus();
			firstValueInput.select();
			ui.pendingValueFocus = null;
		}
	});

	const GROUP_COLORS = ['rgba(66, 135, 245, 0.3)', 'rgba(245, 166, 66, 0.3)', 'rgba(76, 175, 80, 0.3)', 'rgba(156, 39, 176, 0.3)'];

	/** Why a group's value does not compile (null when fine or when there is no value field) */
	function valueError(group: RuleGroup, gi: number): string | null {
		const cfg = config.groups?.[gi];
		if (!cfg?.hasValue) return null;
		return groupValueError(puzzleStore.puzzle, cfg, group.value);
	}

	function isGroupInvalid(group: RuleGroup, gi: number): boolean {
		const cfg = config.groups?.[gi];
		if (!cfg) return false;
		const isCellless = cfg.maxSize === 0;
		if (!isCellless && group.cells.length < cfg.minSize) return true;
		return valueError(group, gi) !== null;
	}

	const VALUE_PLACEHOLDER: Record<GroupValueType, string> = {
		int: '',
		int_expr: 'e.g. 2*x+3',
		array: 'e.g. 1, 3, 5 or 1..4',
		array_expr: 'e.g. x, x+1, 9'
	};

	const VALUE_HELP: Record<GroupValueType, string> = {
		int: 'A whole number',
		int_expr: 'A whole number or an expression over your variables: + - * / % ^ ( ) abs() min() max()',
		array: 'Whole numbers separated by commas; a..b gives every number from a to b',
		array_expr: 'Numbers or expressions over your variables, separated by commas'
	};

	/** Names of the puzzle's free variables (usable in expression values) */
	const variableNames = $derived(scalarVariables(puzzleStore.puzzle).map((v) => v.name));

	/** True when any group of this rule takes an expression */
	const usesExpressions = $derived(
		(config.groups ?? []).some((g) => {
			const t = valueTypeOf(g);
			return g.hasValue && (t === 'int_expr' || t === 'array_expr');
		})
	);

	function groupSizeLabel(group: { cells: { row: number; col: number }[] }, gi: number): string {
		const cfg = config.groups?.[gi];
		if (!cfg) return `${group.cells.length} cells`;
		if (cfg.maxSize === 0) return 'no cells';

		if (cfg.isRegion) {
			if (group.cells.length === 0) return 'no region selected';
			// Look up the regionId from the first cell
			const first = group.cells[0];
			const regionId = puzzleStore.puzzle.cells[first.row]?.[first.col]?.regionId ?? '?';
			return `Region ${regionId} (${group.cells.length} cells)`;
		}

		const { minSize, maxSize } = cfg;
		if (maxSize !== null) return `${group.cells.length} / ${maxSize} cells`;
		return `${group.cells.length} cells (min ${minSize})`;
	}

	function selectGroup(index: number) {
		ui.selectRuleInstance(instance.id, index);
	}

	function updateGroupValue(groupIndex: number, value: string) {
		const type = valueTypeOf(config.groups?.[groupIndex]);
		puzzleStore.setGroupValue(instance.id, groupIndex, parseValueInput(type, value));
	}

	/**
	 * Action: remember the first group's value input so a new instance can focus it.
	 * (Used instead of bind:this because the input is rendered in two variants.)
	 */
	function trackFirstInput(node: HTMLInputElement, groupIndex: number) {
		if (groupIndex === 0) firstValueInput = node;
		return {
			destroy() {
				if (firstValueInput === node) firstValueInput = null;
			}
		};
	}

	// ── Variable bindings ─────────────────────────────────────────────────────

	const occurrences = $derived(bindableOccurrences(config));

	/** True when any required kind has several instances (binding pickers shown) */
	const showBindings = $derived(
		occurrences.some(
			(kind) => puzzleStore.puzzle.variables.filter((v) => v.kind === kind).length > 1
		)
	);

	function varsOfKind(kind: VarKind) {
		return puzzleStore.puzzle.variables.filter((v) => v.kind === kind);
	}

	function boundVarId(oi: number): string {
		return instance.bindings?.[oi] ?? defaultBindings(puzzleStore.puzzle, config)[oi] ?? '';
	}

	/** Hint text for the currently-active group */
	const activeGroupHint = $derived.by(() => {
		const cfg = config.groups?.[ui.selectedGroupIndex];
		if (!cfg) return 'Click cells on the grid to add/remove from the selected group';
		if (cfg.isRegion) return 'Click any cell on the grid to select that cell\'s entire region';
		if (cfg.maxSize === 0) return 'This group has no cells';
		if (cfg.allowRepeats) return 'Left-click to append a cell (repeats allowed); right-click to remove the last occurrence';
		return 'Click cells on the grid to add/remove from the selected group';
	});
</script>

<div class="instance-editor">
	<h4>{config.name}</h4>
	<p class="description">{config.description}</p>

	{#if showBindings}
		<div class="bindings">
			<span class="bindings-label" title="Which variable each of this rule's requirements applies to">Applies to:</span>
			{#each occurrences as kind, oi}
				<select
					class="binding-select"
					value={boundVarId(oi)}
					onchange={(e) => puzzleStore.setInstanceBinding(instance.id, oi, (e.target as HTMLSelectElement).value)}
				>
					{#each varsOfKind(kind) as v (v.id)}
						<option value={v.id}>{v.name}</option>
					{/each}
				</select>
			{/each}
		</div>
	{/if}

	<div class="groups">
		{#each instance.groups as group, gi}
			{@const cfg = config.groups?.[gi]}
			{@const isCellless = cfg?.maxSize === 0}
			{@const isRegion = cfg?.isRegion === true}
			<div
				class="group"
				class:selected={ui.selectedGroupIndex === gi}
				class:invalid={isGroupInvalid(group, gi)}
				class:cellless={isCellless}
				class:region-group={isRegion}
				style="border-left: 3px solid {isGroupInvalid(group, gi) ? 'rgba(211, 47, 47, 0.7)' : GROUP_COLORS[gi % GROUP_COLORS.length]}"
				role="button"
				tabindex="0"
				onclick={() => selectGroup(gi)}
				onkeydown={(e) => e.key === 'Enter' && selectGroup(gi)}
			>
				<div class="group-header">
					<span>
						{cfg?.hasValue && instance.groups.length === 1 ? (cfg.valueLabel ?? 'Group') : `Group ${gi + 1}`}
						{#if isRegion}
							<span
								class="region-badge"
								title="Region group: clicking any cell on the grid selects that cell's entire region"
							>region</span>
						{/if}
					</span>
					{#if !isCellless}
						<span class="cell-count">{groupSizeLabel(group, gi)}</span>
					{/if}
				</div>

				{#if cfg?.hasValue}
					{@const vType = valueTypeOf(cfg)}
					{@const vError = valueError(group, gi)}
					<label class="value-input" class:wide={vType !== 'int'} title={VALUE_HELP[vType]}>
						{cfg.valueLabel ?? 'Value'}:
						{#if vType === 'int'}
							<input
								type="number"
								value={group.value ?? ''}
								placeholder={cfg?.defaultValue !== undefined ? String(cfg.defaultValue) : ''}
								use:trackFirstInput={gi}
								oninput={(e) => updateGroupValue(gi, (e.target as HTMLInputElement).value)}
								onclick={(e) => e.stopPropagation()}
							/>
						{:else}
							<input
								type="text"
								class="expr"
								spellcheck="false"
								autocomplete="off"
								value={group.value ?? ''}
								placeholder={cfg?.defaultValue !== undefined ? String(cfg.defaultValue) : VALUE_PLACEHOLDER[vType]}
								use:trackFirstInput={gi}
								oninput={(e) => updateGroupValue(gi, (e.target as HTMLInputElement).value)}
								onclick={(e) => e.stopPropagation()}
							/>
						{/if}
					</label>
					{#if vError && group.value !== null}
						<p class="value-error">{vError}</p>
					{/if}
				{/if}
			</div>
		{/each}
	</div>

	{#if usesExpressions}
		<p class="hint">
			{#if variableNames.length > 0}
				Values may use your variables: <code>{variableNames.join(', ')}</code>
			{:else}
				Values may be expressions over free variables — add a "Variable" in Setup to use one.
			{/if}
		</p>
	{/if}

	<p class="hint">{activeGroupHint}</p>
</div>

<style>
	.instance-editor {
		padding: 8px;
	}

	h4 {
		margin: 0 0 4px;
		font-size: 14px;
	}

	.description {
		font-size: 11px;
		color: #888;
		margin: 0 0 8px;
	}

	.bindings {
		display: flex;
		align-items: center;
		gap: 5px;
		flex-wrap: wrap;
		margin-bottom: 8px;
		padding: 6px 8px;
		background: #f3e8fd;
		border: 1px solid #d6bbf5;
		border-radius: 4px;
	}

	.bindings-label {
		font-size: 11px;
		font-weight: 600;
		color: #6a1b9a;
		cursor: help;
	}

	.binding-select {
		font-size: 11px;
		padding: 2px 4px;
		border: 1px solid #ccc;
		border-radius: 3px;
	}

	.groups {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.group {
		padding: 6px 8px;
		border-radius: 4px;
		background: #f9f9f9;
		cursor: pointer;
	}

	.group.selected {
		background: #e8f0fe;
	}

	.group.invalid {
		background: #ffebee;
	}

	.group.invalid.selected {
		background: #ffcdd2;
	}

	.group.cellless {
		opacity: 0.95;
	}

	.group-header {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}

	.cell-count {
		font-size: 11px;
		color: #888;
		margin-left: auto;
	}

	.region-badge {
		display: inline-block;
		font-size: 9px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.3px;
		background: #e8f5e9;
		color: #2e7d32;
		border: 1px solid #a5d6a7;
		border-radius: 3px;
		padding: 1px 4px;
		vertical-align: middle;
		cursor: help;
	}

	.value-input {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: 12px;
		margin-top: 4px;
		color: #666;
	}

	.value-input input {
		width: 60px;
		padding: 2px 4px;
		border: 1px solid #ccc;
		border-radius: 3px;
		font-size: 12px;
	}

	.value-input.wide {
		align-items: stretch;
		flex-direction: column;
		gap: 2px;
	}

	.value-input input.expr {
		width: 100%;
		box-sizing: border-box;
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	}

	.value-error {
		margin: 3px 0 0;
		font-size: 11px;
		color: #c62828;
	}

	.hint {
		font-size: 11px;
		color: #aaa;
		font-style: italic;
		margin-top: 8px;
	}

	.hint code {
		font-style: normal;
		color: #6a1b9a;
	}
</style>
