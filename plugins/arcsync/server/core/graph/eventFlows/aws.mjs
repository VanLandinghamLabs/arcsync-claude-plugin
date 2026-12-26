import { ResourceType } from "../types.mjs";
import { consumersOf, soleNeighborOfType } from "./context.mjs";
import { parsePattern, scopedCfnRef, scopedTfRef, scopedTfRefsIn, stringValues } from "./refs.mjs";
// ../core/dist/graph/eventFlows/aws.js
/**
* AWS event derivations: EventBridge rules (CloudFormation and Terraform
* spellings) and SNS subscription filter policies.
*/
/**
* A pattern value Terraform leaves as an unevaluated expression
* (`${each.value.detail_type}`, `${var.event_source}`): it names no event, so
* the node takes the rule's name instead of showing the expression.
*/
function isUnresolved(value) {
	return value.includes("${");
}
function eventsFromRulePattern(pattern, base, ruleName) {
	const dynamic = {
		name: `${ruleName} (dynamic)`,
		idName: `${base.derivedFrom} (dynamic)`
	};
	const detailTypes = stringValues(pattern["detail-type"]);
	if (detailTypes) return detailTypes.map((dt) => ({
		...base,
		...isUnresolved(dt) ? dynamic : { name: dt },
		attributes: {
			detailType: dt,
			pattern
		}
	}));
	const sources = stringValues(pattern.source);
	if (sources) return sources.map((s) => ({
		...base,
		...isUnresolved(s) ? dynamic : { name: `source: ${s}` },
		attributes: {
			source: s,
			pattern
		}
	}));
	return [{
		...base,
		name: `${ruleName} pattern`,
		attributes: { pattern }
	}];
}
function deriveFromCfnRule(rule, { nodeIds, eventBusNamed }) {
	const attrs = rule.attributes;
	const pattern = parsePattern(attrs.EventPattern);
	if (!pattern) return [];
	const busId = scopedCfnRef(attrs.EventBusName, rule.id, nodeIds) ?? (typeof attrs.EventBusName === "string" ? eventBusNamed(attrs.EventBusName) : null);
	const targets = [];
	if (Array.isArray(attrs.Targets)) for (const t of attrs.Targets) {
		const id = scopedCfnRef(t?.Arn, rule.id, nodeIds);
		if (id) targets.push(id);
	}
	return eventsFromRulePattern(pattern, {
		busId,
		targets,
		absorbedIds: [rule.id],
		derivedFrom: rule.id,
		provider: "aws"
	}, rule.name);
}
function deriveFromTfRule(rule, { nodeIds, targetsByRule, eventBusNamed, neighbors, nodesById }) {
	const pattern = parsePattern(rule.attributes.event_pattern ?? rule.attributes.eventPattern);
	if (!pattern) return [];
	const busAttr = rule.attributes.event_bus_name ?? rule.attributes.eventBusName;
	const isPulumi = rule.resourceType === "aws:cloudwatch/eventRule:EventRule";
	let busId = scopedTfRef(busAttr, rule.id, nodeIds);
	if (!busId && typeof busAttr === "string") busId = eventBusNamed(busAttr);
	if (!busId && (isPulumi || busAttr !== void 0)) busId = soleNeighborOfType(rule.id, ResourceType.EVENTBRIDGE_BUS, neighbors, nodesById);
	const linked = targetsByRule.get(rule.id) ?? {
		targetIds: [],
		absorbedIds: []
	};
	return eventsFromRulePattern(pattern, {
		busId,
		targets: linked.targetIds,
		absorbedIds: [rule.id, ...linked.absorbedIds],
		derivedFrom: rule.id,
		provider: "aws"
	}, rule.name);
}
var SNS_ENDPOINT_TYPES = /* @__PURE__ */ new Set([ResourceType.SQS_QUEUE, ResourceType.LAMBDA_FUNCTION]);
function deriveFromSnsSubscription(sub, { nodeIds, neighbors, nodesById }) {
	const isCfn = sub.resourceType === "AWS::SNS::Subscription";
	const isPulumi = sub.resourceType === "aws:sns/topicSubscription:TopicSubscription";
	const rawPolicy = isCfn ? sub.attributes.FilterPolicy : sub.attributes.filter_policy ?? sub.attributes.filterPolicy;
	const policy = parsePattern(rawPolicy);
	if (!policy || Object.keys(policy).length === 0) return [];
	const { attributes } = sub;
	const busId = isCfn ? scopedCfnRef(attributes.TopicArn, sub.id, nodeIds) : scopedTfRef(attributes.topic_arn ?? attributes.topic, sub.id, nodeIds) ?? soleNeighborOfType(sub.id, ResourceType.SNS_TOPIC, neighbors, nodesById);
	const endpoint = isCfn ? scopedCfnRef(attributes.Endpoint, sub.id, nodeIds) : scopedTfRef(attributes.endpoint, sub.id, nodeIds);
	const linkedEndpoints = () => {
		if (isCfn) return [];
		const { endpoint: written, redrive_policy: redrive } = attributes;
		if (!isPulumi && typeof written === "string" && !written.includes("${")) return [];
		const deadLetters = scopedTfRefsIn(redrive, sub.id, nodeIds);
		if (redrive != null && deadLetters.size === 0) return [];
		const others = consumersOf(sub.id, /* @__PURE__ */ new Set([
			sub.id,
			busId,
			...deadLetters
		]), neighbors);
		return others.length === 1 || attributes.for_each !== void 0 ? others.filter((id) => isPulumi || SNS_ENDPOINT_TYPES.has(nodesById.get(id)?.type)) : [];
	};
	const base = {
		busId,
		targets: endpoint ? [endpoint] : linkedEndpoints(),
		absorbedIds: [sub.id],
		derivedFrom: sub.id,
		provider: "aws"
	};
	const keys = Object.keys(policy);
	const soleValues = keys.length === 1 ? stringValues(policy[keys[0]]) : null;
	if (soleValues) return soleValues.map((v) => ({
		...base,
		name: v,
		attributes: { filterPolicy: policy }
	}));
	return [{
		...base,
		name: `${sub.name} filter`,
		attributes: { filterPolicy: policy }
	}];
}
export { deriveFromCfnRule, deriveFromSnsSubscription, deriveFromTfRule };
