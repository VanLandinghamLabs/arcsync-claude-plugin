import { createEdgeIdMinter } from "./edgeIds.mjs";
import { pushTo } from "./multimap.mjs";
import { EdgeType, ResourceType } from "./types.mjs";
// ../core/dist/graph/groupByStack.js
/**
* An ARM resource type's namespace segment ("Microsoft.Web" in
* "Microsoft.Web/serverfarms/plan"). `armParser` ids are `<type>/<name>`, which would
* otherwise read as a stack prefix (#1275).
*
* A guess by shape: a document stem such as `azuredeploy.prod` looks the same and is a real
* boundary, so any prefix in `graph.metadata.stackPrefixes` is trusted over this pattern.
*/
var ARM_PROVIDER_NAMESPACE = /^[A-Za-z][A-Za-z0-9]*\.[A-Za-z0-9]+$/;
/**
* The stack each node id belongs to, by `groupByStack`'s rules: the id's first `/`-segment,
* ARM provider namespaces excluded, and only when the graph has two or more stacks. A node
* with no stack maps to nothing.
*/
function stackMembership(graph) {
	const isArm = graph.metadata?.source === "arm";
	const knownDocumentPrefixes = new Set(graph.metadata?.stackPrefixes ?? []);
	const stackOf = /* @__PURE__ */ new Map();
	const stackNames = /* @__PURE__ */ new Set();
	for (const node of graph.nodes) {
		const slashIdx = node.id.indexOf("/");
		if (slashIdx === -1) continue;
		const stackName = node.id.substring(0, slashIdx);
		if (isArm && ARM_PROVIDER_NAMESPACE.test(stackName) && !knownDocumentPrefixes.has(stackName)) continue;
		stackOf.set(node.id, stackName);
		stackNames.add(stackName);
	}
	return stackNames.size <= 1 ? /* @__PURE__ */ new Map() : stackOf;
}
/**
* CDK's `NestedStack` resource in its parent's template:
* `<scope path><id>NestedStack<id>NestedStackResource<hash>`.
*/
var NESTED_STACK_RESOURCE = /^(.*)NestedStack(.+)NestedStackResource[0-9A-F]{8}$/;
/** The hash CDK appends to a unique id (a nested stack's template file name, a
* Stage stack's artifact id). */
var CDK_ID_HASH = /[0-9A-F]{8}$/;
/**
* The child stack each CDK nested-stack resource deploys, keyed by the resource's node id.
* The child's template file is named after its construct path plus a hash. A resource with
* no single matching stack is left out.
*/
function nestedStackChildren(graph, stackOf = stackMembership(graph)) {
	const stackNames = new Set(stackOf.values());
	const children = /* @__PURE__ */ new Map();
	for (const node of graph.nodes) {
		const parent = stackOf.get(node.id);
		if (parent === void 0 || node.resourceType !== "AWS::CloudFormation::Stack") continue;
		const match = NESTED_STACK_RESOURCE.exec(node.id.slice(parent.length + 1));
		if (!match?.[1].endsWith(match[2])) continue;
		const stem = `${parent.replace(CDK_ID_HASH, "")}${match[1]}`;
		const found = [...stackNames].filter((name) => CDK_ID_HASH.test(name) && name.replace(CDK_ID_HASH, "") === stem);
		if (found.length === 1) children.set(node.id, found[0]);
	}
	return children;
}
/**
* Groups nodes into CloudFormation stack containers using CONTAINS edges.
*
* The stack name is the node id's prefix ("CCHttpApi/CreateFn" is in "CCHttpApi").
* Resources another node already contains are skipped; their container becomes the stack's
* child instead.
*
* Skipped with fewer than 2 stacks. A prefix that looks like an ARM provider namespace
* counts only when `stackPrefixes` names it.
*/
function groupByStack(graph) {
	const alreadyContained = /* @__PURE__ */ new Set();
	for (const edge of graph.edges) if (edge.type === EdgeType.CONTAINS) alreadyContained.add(edge.target);
	const stackOf = stackMembership(graph);
	const stacks = /* @__PURE__ */ new Map();
	for (const [nodeId, stackName] of stackOf) pushTo(stacks, stackName, nodeId);
	if (stacks.size <= 1) return graph;
	const nestedChildren = nestedStackChildren(graph, stackOf);
	const childEngine = /* @__PURE__ */ new Map();
	for (const node of graph.nodes) {
		const child = nestedChildren.get(node.id);
		if (child !== void 0 && node.engine) childEngine.set(child, node.engine);
	}
	const containerOf = (id) => {
		const child = nestedChildren.get(id);
		return child === void 0 ? id : `stack:${child}`;
	};
	const newNodes = graph.nodes.filter((node) => !nestedChildren.has(node.id));
	const newEdges = graph.edges.flatMap((edge) => {
		if (!nestedChildren.has(edge.source) && !nestedChildren.has(edge.target)) return [edge];
		if (edge.type === EdgeType.CONTAINS) return [];
		return [{
			...edge,
			source: containerOf(edge.source),
			target: containerOf(edge.target)
		}];
	});
	const nextEdgeId = createEdgeIdMinter(graph.edges);
	for (const [resourceId, child] of nestedChildren) newEdges.push({
		id: nextEdgeId(),
		source: `stack:${stackOf.get(resourceId)}`,
		target: `stack:${child}`,
		type: EdgeType.CONTAINS
	});
	const stackLabels = new Map(Object.entries(graph.metadata?.stackLabels ?? {}));
	for (const [stackName, nodeIds] of stacks) {
		const stackId = `stack:${stackName}`;
		const engine = childEngine.get(stackName);
		newNodes.push({
			id: stackId,
			type: ResourceType.CLOUDFORMATION_STACK,
			provider: "aws",
			name: stackLabels.get(stackName) ?? stackName,
			resourceType: "AWS::CloudFormation::Stack",
			attributes: {},
			...engine && { engine }
		});
		for (const nodeId of nodeIds) {
			if (alreadyContained.has(nodeId) || nestedChildren.has(nodeId)) continue;
			newEdges.push({
				id: nextEdgeId(),
				source: stackId,
				target: nodeId,
				type: EdgeType.CONTAINS
			});
		}
	}
	return {
		nodes: newNodes,
		edges: newEdges,
		metadata: graph.metadata
	};
}
export { groupByStack, nestedStackChildren, stackMembership };
