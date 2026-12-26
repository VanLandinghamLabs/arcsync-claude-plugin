// ../core/dist/graph/inferredEdge.js
/** Whether an edge is a best guess, which every renderer draws dashed. */
var isInferredEdge = (edge) => edge.inferredCrossEngine === true || edge.inferred === true;
export { isInferredEdge };
