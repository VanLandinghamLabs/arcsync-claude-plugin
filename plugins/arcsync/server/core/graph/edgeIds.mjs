// ../core/dist/graph/edgeIds.js
/**
* Synthetic edge-id minting, shared by every display pass that adds edges. Seeded from the
* highest id present, not `edges.length`: once a pass has removed edges, a length-based
* counter re-mints ids still in use, and the canvas then highlights the wrong edge (#651).
*/
var NUMBERED_EDGE_ID = /^edge-(\d+)$/;
/**
* Returns a minter that yields ids not present in `edges` and never repeats. Pass the
* graph's edges before any removals this pass performs, so a removed id is not reused for a
* different edge.
*/
function createEdgeIdMinter(edges) {
	let highest = 0;
	for (const edge of edges) {
		const match = NUMBERED_EDGE_ID.exec(edge.id);
		if (match) highest = Math.max(highest, Number(match[1]));
	}
	return () => {
		highest += 1;
		return `edge-${highest}`;
	};
}
export { createEdgeIdMinter };
