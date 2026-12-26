import { addTo } from "../multimap.mjs";
import { EdgeType } from "../types.mjs";
// ../core/dist/graph/eventFlows/context.js
/**
* What every deriver is handed and what every deriver returns.
*
* `extractEventFlows` builds one `DeriveContext` per graph and dispatches on
* resource type into the per-provider deriver modules beside this one; those
* modules share nothing with each other except this file and `./refs.js`.
*/
var NEIGHBOR_EDGE_TYPES = /* @__PURE__ */ new Set([
	EdgeType.REFERENCE,
	EdgeType.IAM,
	EdgeType.DEPENDENCY
]);
/** Undirected adjacency over REFERENCE/IAM/DEPENDENCY edges (CONTAINS, EVENT_FLOW excluded). */
function buildNeighborIndex(edges) {
	const index = /* @__PURE__ */ new Map();
	for (const e of edges) {
		if (!NEIGHBOR_EDGE_TYPES.has(e.type)) continue;
		addTo(index, e.source, e.target);
		addTo(index, e.target, e.source);
	}
	return index;
}
/** The same edges as `buildNeighborIndex`, by source only: what each node itself references. */
function buildOutgoingIndex(edges) {
	const index = /* @__PURE__ */ new Map();
	for (const e of edges) if (NEIGHBOR_EDGE_TYPES.has(e.type)) addTo(index, e.source, e.target);
	return index;
}
function consumersOf(nodeId, exclude, neighbors) {
	const set = neighbors.get(nodeId);
	if (!set) return [];
	return [...set].filter((id) => !exclude.has(id)).sort();
}
/** The fields shared by every event a subscription-style node derives. */
function subscriptionBase(nodeId, busId, provider, neighbors) {
	return {
		busId,
		targets: consumersOf(nodeId, /* @__PURE__ */ new Set([nodeId, busId]), neighbors),
		absorbedIds: [nodeId],
		derivedFrom: nodeId,
		provider
	};
}
/** The single REFERENCE/IAM/DEPENDENCY neighbor of the given type, or null if none/ambiguous. */
function soleNeighborOfType(nodeId, type, neighbors, nodesById) {
	const set = neighbors.get(nodeId);
	if (!set) return null;
	const matches = [...set].filter((id) => nodesById.get(id)?.type === type);
	return matches.length === 1 ? matches[0] : null;
}
/** Turn a filter derivation into DerivedEvents; summarized -> one node named "{owner} filter". */
function eventsFromFilter(rawFilter, parsed, base, ownerName) {
	if (!parsed || parsed.summarized) return [{
		...base,
		name: `${ownerName} filter`,
		attributes: { filter: rawFilter }
	}];
	return parsed.names.map((n) => n.endsWith("*") ? {
		...base,
		name: n,
		attributes: {
			prefix: n.slice(0, -1),
			filter: rawFilter
		}
	} : {
		...base,
		name: n,
		attributes: {
			eventType: n,
			filter: rawFilter
		}
	});
}
/** Unwrap a possibly hcl2json-array-wrapped block into its (only) object form. */
function firstBlock(value) {
	const v = Array.isArray(value) ? value[0] : value;
	return v != null && typeof v === "object" && !Array.isArray(v) ? v : null;
}
export { buildNeighborIndex, buildOutgoingIndex, consumersOf, eventsFromFilter, firstBlock, soleNeighborOfType, subscriptionBase };
