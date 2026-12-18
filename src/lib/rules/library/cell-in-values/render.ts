import type { RuleInstance, RenderHelpers, PuzzleState } from '$lib/model/types';

/** The list of allowed values, at the bottom of each cell inside a small outline */
export default function render(
	instance: RuleInstance,
	helpers: RenderHelpers,
	_puzzle: PuzzleState
): void {
	const group = instance.groups[0];
	if (!group || group.value === null || group.cells.length === 0) return;

	const { ctx, cellSize } = helpers;
	const label = String(group.value)
		.split(',')
		.map((part) => part.replace(/\s+/g, ''))
		.filter((part) => part !== '')
		.join(', ');
	if (label === '') return;

	const padX = cellSize * 0.04;
	const maxTextWidth = cellSize * 0.9 - 2 * padX;

	// Shrink long lists so the outline stays inside the cell
	let fontSize = cellSize * 0.15;
	ctx.font = `${fontSize}px sans-serif`;
	let textWidth = ctx.measureText(label).width;
	if (textWidth > maxTextWidth) {
		fontSize = Math.max(5, (fontSize * maxTextWidth) / textWidth);
		ctx.font = `${fontSize}px sans-serif`;
		textWidth = Math.min(maxTextWidth, ctx.measureText(label).width);
	}

	const boxW = textWidth + 2 * padX;
	const boxH = fontSize * 1.3;
	const radius = boxH * 0.3;

	for (const cell of group.cells) {
		const tl = helpers.cellTopLeft(cell);
		const x = tl.x + (cellSize - boxW) / 2;
		const y = tl.y + cellSize - boxH - cellSize * 0.04;

		ctx.beginPath();
		ctx.roundRect(x, y, boxW, boxH, radius);
		ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
		ctx.fill();
		ctx.lineWidth = Math.max(1, cellSize * 0.02);
		ctx.strokeStyle = '#6a1b9a';
		ctx.stroke();

		ctx.fillStyle = '#4a148c';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(label, tl.x + cellSize / 2, y + boxH / 2, maxTextWidth);
	}
}
