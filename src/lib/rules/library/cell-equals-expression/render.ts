import type { RuleInstance, RenderHelpers, PuzzleState } from '$lib/model/types';

/** The expression, written small in the top-right corner of each cell as "= expr" (top-left is where cage sums go) */
export default function render(
	instance: RuleInstance,
	helpers: RenderHelpers,
	_puzzle: PuzzleState
): void {
	const group = instance.groups[0];
	if (!group || group.value === null || group.cells.length === 0) return;

	// helpers.text shrinks long labels to fit the cell
	const label = `= ${String(group.value).replace(/\s+/g, '')}`;
	const fontSize = helpers.cellSize * 0.18;

	for (const cell of group.cells) {
		helpers.text(cell, label, 'top-right', fontSize, '#6a1b9a');
	}
}
