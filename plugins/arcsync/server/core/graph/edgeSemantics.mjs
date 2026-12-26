import "./analyzeAccessPatterns.mjs";
import { ResourceType } from "./types.mjs";
import { isInferredEdge } from "./inferredEdge.mjs";
// ../core/dist/graph/edgeSemantics.js
/** Where a head is pinned to the edge's end point: its apex, so the tip touches
* the node border rather than half the head sitting inside the node. Scaling
* (the zoomed-out widening) grows the head back along the line, away from it. */
var ARROWHEAD_ANCHOR = {
	originX: "center",
	originY: "top"
};
({ ...ARROWHEAD_ANCHOR });
ResourceType.IAM_ROLE, ResourceType.IAM_POLICY, ResourceType.EC2_SECURITY_GROUP, ResourceType.GCP_IAM_BINDING, ResourceType.GCP_IAM_MEMBER, ResourceType.GCP_SERVICE_ACCOUNT, ResourceType.GCP_COMPUTE_FIREWALL, ResourceType.AZURE_ROLE_ASSIGNMENT, ResourceType.AZURE_USER_IDENTITY, ResourceType.AZURE_NSG;
/**
* The verb a `foldNetworkGlue`-minted edge carries, by the join it replaced. Here rather
* than in the fold pass because both renderers import this module on the draw path, and it
* must not pull that pass in.
*
* A route puts its destination on `ResourceEdge.label` (`routes 0.0.0.0/0`); the bare word
* is for a route without one.
*/
var FOLD_VERBS = {
	routeTableAssociation: "routes via",
	route: "routes",
	gatewayAttachment: "attaches",
	securityGroupRule: "connects",
	listener: "forwards",
	networkAclAssociation: "filtered by"
};
ResourceType.ROUTE53_RECORD, ResourceType.ROUTE53_ZONE, ResourceType.CLOUDFRONT_DISTRIBUTION, ResourceType.ELB_LOAD_BALANCER;
ResourceType.LAMBDA_FUNCTION, ResourceType.ECS_SERVICE, ResourceType.EC2_INSTANCE, ResourceType.APPSYNC_API, ResourceType.SFN_STATE_MACHINE, ResourceType.GCP_CLOUD_FUNCTION, ResourceType.GCP_CLOUD_RUN_SERVICE, ResourceType.GCP_COMPUTE_INSTANCE, ResourceType.GCP_APP_ENGINE, ResourceType.AZURE_FUNCTION_APP, ResourceType.AZURE_APP_SERVICE, ResourceType.AZURE_CONTAINER_GROUP, ResourceType.AZURE_VIRTUAL_MACHINE, ResourceType.AZURE_LINUX_VM, ResourceType.AZURE_WINDOWS_VM;
ResourceType.RDS_INSTANCE, ResourceType.RDS_CLUSTER, ResourceType.REDSHIFT_CLUSTER, ResourceType.OPENSEARCH_DOMAIN;
export { ARROWHEAD_ANCHOR, FOLD_VERBS, isInferredEdge };
