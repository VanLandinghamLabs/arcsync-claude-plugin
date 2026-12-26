// ../core/dist/graph/fallbackRail.js
/**
* Attribute keys that name a CloudWatch log group rather than a queue or a
* function. A log group is hidden as a node and leaves its name on its owner's
* rail, so the tag has to say `LOGS` and not `DLQ`.
*/
var FALLBACK_LOG_KEYS = /* @__PURE__ */ new Set([
	"loggroup",
	"loggroupname",
	"loggingconfig",
	"logconfiguration"
]);
/** Attribute keys are compared case- and separator-insensitively, so one entry
* covers the CloudFormation, Terraform and Pulumi spellings of a property. */
function normalizeKey(key) {
	return key.toLowerCase().replace(/[_-]/g, "");
}
/**
* Keys whose subtree declares a fallback target, matched against attribute keys and against
* `ResourceEdge.viaProperty`. Normalized (lowercase, `_`/`-` stripped), so `RedrivePolicy`,
* `redrive_policy` and `redrivePolicy` are one entry.
*
* `redriveallowpolicy` is deliberately absent: it names the queues allowed to redrive into
* this one, so folding on it would swallow a real source queue.
*/
var FALLBACK_KEYS = /* @__PURE__ */ new Set([
	"redrivepolicy",
	"deadletterconfig",
	"deadletterqueue",
	"deadlettertarget",
	"deadlettertargetarn",
	"deadletterarn",
	"onfailure",
	"forwarddeadletteredmessagesto",
	"deadletterdestination",
	...FALLBACK_LOG_KEYS
]);
/**
* Whether a parser should record `property` as an edge's `viaProperty`.
*
* The Terraform plan and ARM parsers tag only fallback-keyed properties. The Pulumi plan
* parser tags every edge (#2936), because its inputs keep no reference at all, so every
* reader must test a tag with this function. Why the others do not:
*
* 1. Callers keep the first property that names a target, so tagging all of them would make
* the fold depend on JSON key order.
*
* 2. The field is persisted, and `writeHistorySnapshot` stores the graph inline against
* DynamoDB's 400 KB item cap.
*
* 3. It reaches anonymous gallery viewers, so it should hold only a handful of known key
* names.
*/
function isFallbackProperty(property) {
	return FALLBACK_KEYS.has(normalizeKey(property));
}
/** One property by normalized key, so a CloudFormation `MinCapacity` and a
* Terraform `min_capacity` reach the same reader. The folds' one shared
* reader: a fix here reaches every fold. */
function readAttribute(bag, wanted) {
	return readAttributeEntry(bag, wanted)?.value;
}
/** `readAttribute`, plus the key as the parser spelled it. */
function readAttributeEntry(bag, wanted) {
	if (!bag) return void 0;
	for (const [key, value] of Object.entries(bag)) if (normalizeKey(key) === wanted) return {
		key,
		value
	};
}
function readString(bag, wanted) {
	const value = readAttribute(bag, wanted);
	return typeof value === "string" && value.length > 0 ? value : void 0;
}
/**
* The rail's short type tag, keyed off the normalized attribute key that declared a
* fallback fold, or off the join resource's name for `foldNetworkGlue`. One switch for
* both, because the tag drives `fallbackRailNameLeft`.
*/
function railLabelFor(key) {
	if (FALLBACK_LOG_KEYS.has(key)) return "LOGS";
	if (key === "onfailure") return "ON FAIL";
	if (key === "route") return "ROUTE";
	if (key === "instanceprofile") return "PROFILE";
	if (key === "subscription") return "SUB";
	if (key === "target") return "TARGET";
	if (key === "ingress") return "INGRESS";
	if (key === "egress") return "EGRESS";
	if (key === "listener") return "LISTENER";
	if (key === "invokeconfig") return "ASYNC";
	return "DLQ";
}
/**
* One rail, from the node it folds. Every producer builds the shape here, so their contents
* cannot disagree. `policy` is the caller's: a dead-letter rail expands to a redrive policy
* and a route's to its destination.
*/
function fallbackRailFor(folded, label, policy, name) {
	return {
		nodeId: folded.id,
		name: name ?? folded.name,
		label,
		policy
	};
}
/**
* The nodes a fold leaves behind: the folded ones dropped, and each survivor's new rails
* appended to what it already carries. Never replace them: `filterGraphForDisplay` stamps a
* LOGS rail before the folds run.
*/
function nodesAfterFold(nodes, foldedIds, railsByParent) {
	return nodes.filter((n) => !foldedIds.has(n.id)).map((n) => {
		const rails = railsByParent.get(n.id);
		return rails ? {
			...n,
			fallbackRails: [...n.fallbackRails ?? [], ...rails]
		} : n;
	});
}
/** The logical id a reference names: `{ Ref: X }`, `{ "Fn::GetAtt": [X, ...] }`,
* `${aws_sqs_queue.x.arn}`, or a literal id. */
function referenceToken(value) {
	if (typeof value === "string") {
		if (!value.startsWith("${")) return value || void 0;
		return value.slice(2, -1).replace(/\[[^\]]*\]/g, "").replace(/\.(id|arn)$/, "");
	}
	if (!value || typeof value !== "object" || Array.isArray(value)) return void 0;
	const ref = value.Ref;
	if (typeof ref === "string") return ref;
	const getAtt = value["Fn::GetAtt"];
	if (Array.isArray(getAtt) && typeof getAtt[0] === "string") return getAtt[0];
	if (typeof getAtt === "string") return getAtt.split(".")[0];
}
function namesNode(token, node) {
	return node.id === token || node.id.endsWith(`/${token}`) || node.id.endsWith(`.${token}`) || node.name === token;
}
export { FALLBACK_KEYS, FALLBACK_LOG_KEYS, fallbackRailFor, isFallbackProperty, namesNode, nodesAfterFold, normalizeKey, railLabelFor, readAttribute, readAttributeEntry, readString, referenceToken };
