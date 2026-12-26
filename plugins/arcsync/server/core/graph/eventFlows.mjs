import { deriveFromCfnRule, deriveFromSnsSubscription, deriveFromTfRule } from "./eventFlows/aws.mjs";
import { deriveFromEventGridSubscription, deriveFromServiceBusRule } from "./eventFlows/azure.mjs";
import { buildNeighborIndex, buildOutgoingIndex, soleNeighborOfType } from "./eventFlows/context.mjs";
import { deriveFromEventarcTrigger, deriveFromPubsubSubscription } from "./eventFlows/gcp.mjs";
import { resolveTfRef, scopedIdMatch, scopedTfRef, scopedTfRefsIn, stringValues } from "./eventFlows/refs.mjs";
import { addTo, pushTo } from "./multimap.mjs";
import { EdgeType, ResourceType, hasGraphArrays } from "./types.mjs";
// ../core/dist/graph/eventFlows.js
var SCHEMA_RESOURCE_TYPES = /* @__PURE__ */ new Set(["AWS::EventSchemas::Schema", "aws_schemas_schema"]);
function schemaNameTail(name) {
	const idx = Math.max(name.lastIndexOf("/"), name.lastIndexOf("@"));
	return idx === -1 ? name : name.slice(idx + 1);
}
function parseSchemaContent(raw) {
	if (typeof raw !== "string") return null;
	try {
		return JSON.parse(raw);
	} catch {
		return null;
	}
}
/** Map schema-name tail -> parsed payload, for AWS::EventSchemas::Schema / aws_schemas_schema nodes. */
function buildSchemaByTail(nodes) {
	const byTail = /* @__PURE__ */ new Map();
	for (const node of nodes) {
		if (!SCHEMA_RESOURCE_TYPES.has(node.resourceType)) continue;
		const isCfn = node.resourceType === "AWS::EventSchemas::Schema";
		const rawName = isCfn ? node.attributes.SchemaName : node.attributes.name;
		const name = typeof rawName === "string" ? rawName : node.name;
		const content = parseSchemaContent(isCfn ? node.attributes.Content : node.attributes.content);
		if (content === null) continue;
		byTail.set(schemaNameTail(name), content);
	}
	return byTail;
}
/**
* Derived event node id. A multi-stack bus id is `{Stack}/{Logical}`; keep that prefix in
* front of `event:` so `groupByStack` puts the event in the bus's own stack.
*
* The event name is arbitrary user text, so a `/` in it is replaced (in the id only) or it
* would read as a stack separator.
*/
function eventNodeId(busId, name) {
	const safeName = name.replaceAll("/", ":");
	if (!busId) return `event:default:${safeName}`;
	const slashIdx = busId.lastIndexOf("/");
	if (slashIdx === -1) return `event:${busId}:${safeName}`;
	return `${busId.slice(0, slashIdx)}/event:${busId.slice(slashIdx + 1)}:${safeName}`;
}
/** Collect valid publish facts (dynamic and nameless facts are unresolvable, skip). Read-only. */
function collectPublishFacts(nodes) {
	const facts = [];
	for (const node of nodes) {
		const publishes = node.attributes?.publishes;
		if (!Array.isArray(publishes)) continue;
		for (const raw of publishes) {
			if (raw == null || typeof raw !== "object") continue;
			const p = raw;
			if (p.dynamic === true) continue;
			if (typeof p.eventName !== "string" || p.eventName === "") continue;
			const payloadShape = p.payloadShape != null && typeof p.payloadShape === "object" && !Array.isArray(p.payloadShape) ? p.payloadShape : void 0;
			facts.push({
				fnId: node.id,
				eventName: p.eventName,
				busRef: typeof p.busRef === "string" ? p.busRef : void 0,
				payloadShape
			});
		}
	}
	return facts;
}
/**
* `attributes.consumes` per node id: payload shapes read off the handlers that receive an
* event. In most codebases an event's fields are declared only there, as a type on the
* consuming handler.
*/
function collectConsumeFacts(nodes) {
	const byNode = /* @__PURE__ */ new Map();
	for (const node of nodes) {
		const consumes = node.attributes?.consumes;
		if (!Array.isArray(consumes)) continue;
		const facts = [];
		for (const raw of consumes) {
			if (raw == null || typeof raw !== "object") continue;
			const c = raw;
			if (c.payloadShape == null || typeof c.payloadShape !== "object") continue;
			if (Array.isArray(c.payloadShape)) continue;
			facts.push({
				eventName: typeof c.eventName === "string" ? c.eventName : void 0,
				payloadShape: c.payloadShape
			});
		}
		if (facts.length > 0) byNode.set(node.id, facts);
	}
	return byNode;
}
/**
* Every consume fact reachable from one event's targets, then one hop past any target that
* declares nothing itself. The hop covers EventBridge -> SQS -> Lambda, where the queue is
* the target.
*
* `counted` stops a node's facts being taken twice. `neighbors` is undirected, so a hop can
* land on a producer of the queue, and the caller still has to check what a fact claims.
*/
function consumerCandidatesFor(targets, consumeFacts, neighbors) {
	const counted = /* @__PURE__ */ new Set();
	const out = [];
	const ownersByKey = /* @__PURE__ */ new Map();
	const take = (id) => {
		if (counted.has(id)) return false;
		const facts = consumeFacts.get(id);
		if (!facts) return false;
		counted.add(id);
		for (const f of facts) {
			const key = consumeKey(f);
			addTo(ownersByKey, key, id);
		}
		out.push(...facts);
		return true;
	};
	for (const target of targets) {
		if (take(target)) continue;
		for (const hop of neighbors.get(target) ?? []) take(hop);
	}
	const seenKeys = /* @__PURE__ */ new Set();
	return {
		candidates: out.filter((c) => {
			const key = consumeKey(c);
			if (seenKeys.has(key)) return false;
			seenKeys.add(key);
			return true;
		}),
		ownersByKey
	};
}
/**
* Identity of a consume fact for counting: its content, never the object. Two handlers
* unpacking the same interface produce equal facts as different objects, and an identity
* key would make the label depend on edge order.
*/
function consumeKey(c) {
	return JSON.stringify([c.eventName ?? null, c.payloadShape]);
}
/**
* Consumer-declared payloads per event node id.
*
* Resolved for every event at once: an untagged shape reachable from two events describes
* at most one of them, so it must label neither, and per-event resolution cannot see that.
*/
function resolveConsumerPayloads(entries, consumeFacts, neighbors) {
	const out = /* @__PURE__ */ new Map();
	if (consumeFacts.size === 0) return out;
	const found = entries.map((entry) => ({
		...entry,
		...consumerCandidatesFor(entry.targets, consumeFacts, neighbors)
	}));
	const eventsPerOwner = /* @__PURE__ */ new Map();
	for (const { ownersByKey } of found) {
		const reached = /* @__PURE__ */ new Set();
		for (const owners of ownersByKey.values()) for (const owner of owners) reached.add(owner);
		for (const owner of reached) eventsPerOwner.set(owner, (eventsPerOwner.get(owner) ?? 0) + 1);
	}
	for (const { id, name, candidates, ownersByKey } of found) {
		const named = candidates.filter((c) => c.eventName === name);
		if (named.length === 1) {
			out.set(id, named[0].payloadShape);
			continue;
		}
		const sole = candidates.length === 1 ? candidates[0] : void 0;
		if (!sole) continue;
		if (sole.eventName !== void 0) continue;
		let exclusive = true;
		for (const owner of ownersByKey.get(consumeKey(sole)) ?? []) if (eventsPerOwner.get(owner) !== 1) exclusive = false;
		if (!exclusive) continue;
		out.set(id, sole.payloadShape);
	}
	return out;
}
/** AWS services that put their own events on the default bus, and the
* resource that emits them. A rule matching `source: aws.ecs` subscribes to
* every cluster's task and container state changes, so the cluster is the
* event's producer even though no IaC names it as one. */
var AWS_SOURCE_EMITTERS = /* @__PURE__ */ new Map([["aws.ecs", ResourceType.ECS_CLUSTER]]);
var BUS_NODE_TYPES = /* @__PURE__ */ new Set([
	ResourceType.EVENTBRIDGE_BUS,
	ResourceType.SNS_TOPIC,
	ResourceType.GCP_PUBSUB_TOPIC
]);
/**
* Provider for a producer-derived event node, mirroring how consumer
* derivations label DerivedEvents (GCP topics -> "gcp", Azure -> "azure",
* everything else / no bus -> "aws").
*/
function derivedProviderOf(busNode) {
	if (!busNode) return "aws";
	if (busNode.type === ResourceType.GCP_PUBSUB_TOPIC) return "gcp";
	if (busNode.provider === "azurerm" || busNode.provider === "azure") return "azure";
	return "aws";
}
var isBus = (node) => BUS_NODE_TYPES.has(node.type);
/** The one bus a rule means by `ref`: the one its template names so, else the
* one whose card is titled so. A title may be a declared name instead, so it
* must not stand in the way of a real name. Null when two would do. */
function busNamed(ref, buses) {
	const ownName = ({ attributes }) => attributes.Name ?? attributes.name;
	const named = buses.filter((bus) => ownName(bus) === ref);
	const found = named.length > 0 ? named : buses.filter((bus) => bus.name === ref);
	return found.length === 1 ? found[0].id : null;
}
/**
* Resolve a publish fact's busRef to a node id: a scoped id match first, accepted only when
* that node is a bus or topic, then a unique name match (`busNamed`). Two same-named buses,
* or no match, resolve to null, and the caller falls back to a name-only join.
*/
function resolveBusRef(busRef, ownerId, nodeIds, nodesById) {
	const idMatch = scopedIdMatch(busRef, ownerId, nodeIds);
	if (idMatch) {
		const idMatchNode = nodesById.get(idMatch);
		if (idMatchNode && BUS_NODE_TYPES.has(idMatchNode.type)) return idMatch;
	}
	return busNamed(busRef, [...nodesById.values()].filter(isBus));
}
function newEventEntry(id, name, provider, attributes, busId, unconsumed) {
	return {
		node: {
			id,
			type: ResourceType.EVENT_TYPE,
			provider,
			name,
			resourceType: "arcsync:event",
			attributes: {
				...attributes,
				derivedFrom: []
			}
		},
		targets: /* @__PURE__ */ new Set(),
		busId,
		derivedFrom: [],
		producerIds: /* @__PURE__ */ new Set(),
		emitterIds: /* @__PURE__ */ new Set(),
		unconsumed
	};
}
/**
* Which engine a derived event belongs to: its bus's engine when the bus has one, else the
* single engine its producers and consumers agree on, else unset.
*
* `groupByEngine` only sweeps nodes with an `.engine`. Without one the event sits outside
* the engine containers, and dagre places it past the container's full width instead of
* beside its neighbours.
*
* The bus outranks the vote because the bus id's stack prefix already puts the event in
* that stack. A different engine from the vote would make the stack's children disagree,
* and `groupByEngine` would then leave the whole stack out of every engine box.
*
* A neighbour with no `engine` is ignored, not a disagreement. `absorbed` ids are skipped,
* because this pass deletes them: one could brand the event with a removed node's engine or
* veto a real one.
*/
function resolveEventEngine(entry, nodesById, absorbed) {
	const busEngine = entry.busId ? nodesById.get(entry.busId)?.engine : void 0;
	if (busEngine) return busEngine;
	const voted = voteEngine([...entry.targets, ...entry.producerIds], nodesById, absorbed);
	if (voted !== null) return voted;
	return voteEngine(entry.emitterIds, nodesById, absorbed) ?? void 0;
}
/** The engine the voters agree on; `undefined` when they disagree, `null`
* when none of them carries one. */
function voteEngine(ids, nodesById, absorbed) {
	let engine = null;
	for (const id of ids) {
		if (absorbed.has(id)) continue;
		const candidate = nodesById.get(id)?.engine;
		if (!candidate) continue;
		if (engine === null) engine = candidate;
		else if (engine !== candidate) return void 0;
	}
	return engine;
}
/** Which deriver reads a consumer node, by the resource type each parser emits. */
var DERIVER_BY_TYPE = /* @__PURE__ */ new Map([
	["AWS::Events::Rule", deriveFromCfnRule],
	["aws_cloudwatch_event_rule", deriveFromTfRule],
	["aws:cloudwatch/eventRule:EventRule", deriveFromTfRule],
	["AWS::SNS::Subscription", deriveFromSnsSubscription],
	["aws_sns_topic_subscription", deriveFromSnsSubscription],
	["aws:sns/topicSubscription:TopicSubscription", deriveFromSnsSubscription],
	["google_pubsub_subscription", deriveFromPubsubSubscription],
	["google_eventarc_trigger", deriveFromEventarcTrigger],
	["azurerm_eventgrid_event_subscription", deriveFromEventGridSubscription],
	["azurerm_servicebus_subscription_rule", deriveFromServiceBusRule],
	["Microsoft.ServiceBus/namespaces/topics/subscriptions/rules", deriveFromServiceBusRule]
]);
/** ARM nests an Event Grid subscription under its scope, so its type is a family.
* `unknown` because a stored graph can predate the parser guard that keeps a
* Type-less CloudFormation resource out (#1434). */
function deriverFor(resourceType) {
	if (typeof resourceType !== "string") return void 0;
	const exact = DERIVER_BY_TYPE.get(resourceType);
	if (exact) return exact;
	return resourceType.startsWith("Microsoft.EventGrid/") && resourceType.endsWith("/eventSubscriptions") ? deriveFromEventGridSubscription : void 0;
}
/** Resource types an `aws_cloudwatch_event_target` references that are never what it invokes. */
var NON_TARGET_TYPES = /* @__PURE__ */ new Set([ResourceType.IAM_ROLE, ResourceType.EVENTBRIDGE_RULE]);
/** An `arn` the parser may have followed into another module: a `var.*` or `module.*` reference. */
var THROUGH_MODULE = /\$\{\s*(?:var|module)\./;
/** A reference this pass cannot follow but the parser did: a variable, module output or local. */
var INDIRECT = /\$\{\s*(?:var|module|local)\./;
/**
* Target attributes whose indirect values do not stop the fallback: the rule, role and bus
* are taken out below, and the rest are not resources. Any other attribute (`depends_on`, a
* DLQ, an input) can reach another resource through a module just as `arn` does.
*/
var ACCOUNTED_FOR = /* @__PURE__ */ new Set([
	"rule",
	"role_arn",
	"event_bus_name",
	"count",
	"for_each",
	"target_id",
	"input_path",
	"retry_policy",
	"region",
	"force_destroy"
]);
/**
* What a Terraform `aws_cloudwatch_event_target` invokes: its `arn` when that names a node
* directly. When it is a `var.*` or a `module.*` output, the references the target itself
* makes, minus the rule, its bus, the role and whatever its other attributes name directly.
* One left is the target. Two left, or another indirect attribute (`ACCOUNTED_FOR`), and
* nothing is guessed. A literal ARN names something outside the upload.
*/
function tfTargetIds(target, ruleId, nodeIds, outRefs, nodesById) {
	const { arn, ...rest } = target.attributes;
	const direct = scopedTfRef(arn, target.id, nodeIds);
	if (direct) return [direct];
	if (typeof arn !== "string" || !THROUGH_MODULE.test(arn)) return [];
	const others = Object.entries(rest).filter(([key]) => !ACCOUNTED_FOR.has(key));
	if (INDIRECT.test(JSON.stringify(others))) return [];
	const excluded = scopedTfRefsIn(rest, target.id, nodeIds);
	excluded.add(ruleId);
	for (const id of outRefs.get(ruleId) ?? []) if (nodesById.get(id)?.type === ResourceType.EVENTBRIDGE_BUS) excluded.add(id);
	const left = [...outRefs.get(target.id) ?? []].filter((id) => {
		const type = nodesById.get(id)?.type;
		return !excluded.has(id) && !(type && NON_TARGET_TYPES.has(type));
	});
	return left.length === 1 ? left : [];
}
/**
* Display-time pass: lift EventBridge patterns, SNS filter policies, Pub/Sub filters,
* Eventarc criteria, Event Grid event types and Service Bus rule filters into event nodes,
* one per event type per bus or topic. The rule or subscription node is absorbed, and its
* edges become bus -> event -> consumer EVENT_FLOW edges. Pure; returns the input unchanged
* when nothing is derivable.
*/
function extractEventFlows(graph) {
	if (!hasGraphArrays(graph)) return graph;
	const nodeIds = new Set(graph.nodes.map((n) => n.id));
	const neighbors = buildNeighborIndex(graph.edges);
	const outRefs = buildOutgoingIndex(graph.edges);
	const containsParent = /* @__PURE__ */ new Map();
	for (const e of graph.edges) if (e.type === EdgeType.CONTAINS) containsParent.set(e.target, e.source);
	const nodesById = /* @__PURE__ */ new Map();
	for (const node of graph.nodes) nodesById.set(node.id, node);
	const subTopicOf = (subId) => {
		const subNode = nodesById.get(subId);
		if (subNode && subNode.resourceType === "azurerm_servicebus_subscription") return resolveTfRef(subNode.attributes.topic_id);
		return containsParent.get(subId) ?? null;
	};
	const pubsubTopics = /* @__PURE__ */ new Map();
	for (const node of graph.nodes) if (node.type === ResourceType.GCP_PUBSUB_TOPIC) {
		pubsubTopics.set(node.name, node.id);
		pubsubTopics.set(node.id, node.id);
	}
	const eventBuses = graph.nodes.filter((n) => n.type === ResourceType.EVENTBRIDGE_BUS);
	const derived = [];
	const targetsByRule = /* @__PURE__ */ new Map();
	const ruleEntry = (ruleId) => {
		let entry = targetsByRule.get(ruleId);
		if (!entry) {
			entry = {
				targetIds: [],
				absorbedIds: []
			};
			targetsByRule.set(ruleId, entry);
		}
		return entry;
	};
	for (const node of graph.nodes) {
		if (node.resourceType === "aws_cloudwatch_event_target") {
			const ruleId = scopedTfRef(node.attributes.rule, node.id, nodeIds) ?? soleNeighborOfType(node.id, ResourceType.EVENTBRIDGE_RULE, neighbors, nodesById);
			if (!ruleId) continue;
			const entry = ruleEntry(ruleId);
			entry.absorbedIds.push(node.id);
			entry.targetIds.push(...tfTargetIds(node, ruleId, nodeIds, outRefs, nodesById));
		}
		if (node.resourceType === "aws:cloudwatch/eventTarget:EventTarget") {
			const ruleId = soleNeighborOfType(node.id, ResourceType.EVENTBRIDGE_RULE, neighbors, nodesById);
			if (!ruleId) continue;
			const entry = ruleEntry(ruleId);
			entry.absorbedIds.push(node.id);
			const arnRef = typeof node.attributes.arn === "string" ? node.attributes.arn : null;
			if (arnRef && nodeIds.has(arnRef)) entry.targetIds.push(arnRef);
			else for (const nb of neighbors.get(node.id) ?? []) if (nb !== ruleId) entry.targetIds.push(nb);
		}
	}
	const ctx = {
		nodeIds,
		neighbors,
		nodesById,
		targetsByRule,
		eventBusNamed: (name) => busNamed(name, eventBuses),
		pubsubTopics,
		containsParent,
		subTopicOf
	};
	for (const node of graph.nodes) {
		const derive = deriverFor(node.resourceType);
		if (derive) derived.push(...derive(node, ctx));
	}
	const publishFacts = collectPublishFacts(graph.nodes);
	if (derived.length === 0 && publishFacts.length === 0) return graph;
	const schemaByTail = buildSchemaByTail(graph.nodes);
	const consumeFacts = collectConsumeFacts(graph.nodes);
	const emittersByType = /* @__PURE__ */ new Map();
	const emittersOf = (type) => {
		let ids = emittersByType.get(type);
		if (!ids) {
			ids = graph.nodes.filter((n) => n.type === type).map((n) => n.id);
			emittersByType.set(type, ids);
		}
		return ids;
	};
	const events = /* @__PURE__ */ new Map();
	const absorbed = /* @__PURE__ */ new Set();
	for (const d of derived) {
		for (const id of d.absorbedIds) absorbed.add(id);
		const eventId = eventNodeId(d.busId, d.idName ?? d.name);
		let entry = events.get(eventId);
		if (!entry) {
			entry = newEventEntry(eventId, d.name, d.provider, d.attributes, d.busId, false);
			events.set(eventId, entry);
		}
		for (const t of d.targets) entry.targets.add(t);
		entry.derivedFrom.push(d.derivedFrom);
		const own = d.attributes.source;
		const pattern = d.attributes.pattern;
		const sources = typeof own === "string" ? [own] : stringValues(pattern?.source) ?? [];
		for (const source of sources) {
			const emitterType = AWS_SOURCE_EMITTERS.get(source);
			if (!emitterType) continue;
			for (const id of emittersOf(emitterType)) entry.emitterIds.add(id);
		}
	}
	const sameName = /* @__PURE__ */ new Map();
	const indexByName = (e) => pushTo(sameName, e.node.name, e);
	for (const e of events.values()) indexByName(e);
	const withResolvedBus = publishFacts.map((fact) => ({
		fact,
		resolvedBusId: fact.busRef ? resolveBusRef(fact.busRef, fact.fnId, nodeIds, nodesById) : null
	}));
	const orderedFacts = [...withResolvedBus.filter((f) => f.resolvedBusId), ...withResolvedBus.filter((f) => !f.resolvedBusId)];
	for (const { fact, resolvedBusId } of orderedFacts) {
		let entry;
		let joinBusId = resolvedBusId;
		if (resolvedBusId) entry = events.get(eventNodeId(resolvedBusId, fact.eventName));
		else {
			const candidates = sameName.get(fact.eventName) ?? [];
			if (candidates.length > 1) continue;
			if (candidates.length === 1) {
				entry = candidates[0];
				joinBusId = entry.busId;
			} else joinBusId = null;
		}
		if (!entry) {
			const eventId = eventNodeId(joinBusId, fact.eventName);
			entry = newEventEntry(eventId, fact.eventName, derivedProviderOf(joinBusId ? nodesById.get(joinBusId) : void 0), {
				eventType: fact.eventName,
				unconsumed: true
			}, joinBusId, true);
			events.set(eventId, entry);
			indexByName(entry);
		}
		entry.producerIds.add(fact.fnId);
		if (fact.payloadShape) {
			const detailType = entry.node.attributes.detailType;
			if (!(typeof detailType === "string" && schemaByTail.has(detailType))) entry.node.attributes.payload = fact.payloadShape;
		}
	}
	const nodes = graph.nodes.filter((n) => !absorbed.has(n.id));
	const edges = graph.edges.filter((e) => !absorbed.has(e.source) && !absorbed.has(e.target));
	const consumerPayloads = resolveConsumerPayloads([...events.values()].map((e) => ({
		id: e.node.id,
		name: e.node.name,
		targets: e.targets
	})), consumeFacts, neighbors);
	let counter = 0;
	const flow = (source, target) => {
		counter++;
		edges.push({
			id: `event-flow-${counter}`,
			source,
			target,
			type: EdgeType.EVENT_FLOW
		});
	};
	for (const entry of events.values()) {
		entry.node.attributes.derivedFrom = entry.derivedFrom;
		const detailType = entry.node.attributes.detailType;
		if (typeof detailType === "string" && schemaByTail.has(detailType)) entry.node.attributes.schema = schemaByTail.get(detailType);
		if (entry.node.attributes.payload === void 0 && entry.node.attributes.schema === void 0) {
			const consumed = consumerPayloads.get(entry.node.id);
			if (consumed) entry.node.attributes.payload = consumed;
		}
		const engine = resolveEventEngine(entry, nodesById, absorbed);
		if (engine) entry.node.engine = engine;
		nodes.push(entry.node);
		if (entry.busId) {
			if (entry.unconsumed) flow(entry.node.id, entry.busId);
			else flow(entry.busId, entry.node.id);
		}
		for (const target of entry.targets) if (!absorbed.has(target)) flow(entry.node.id, target);
		for (const producerId of /* @__PURE__ */ new Set([...entry.producerIds, ...entry.emitterIds])) if (!absorbed.has(producerId)) flow(producerId, entry.node.id);
	}
	return {
		...graph,
		nodes,
		edges
	};
}
export { extractEventFlows };
