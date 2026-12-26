// ../core/dist/graph/typeLookup.js
/**
* Reads a discriminator-keyed table without walking the prototype chain.
*
* `ResourceNode.type` is a plain string at runtime: a stored graph is cast, never
* validated. A node typed `constructor` reads a function out of any plain object indexed
* with it, which `?? fallback` does not catch, and `__proto__` reads an object, so
* rejecting functions is not enough. A bad label can break a whole Mermaid diagram or make
* `renderMermaid` throw (#1125).
*
* `node.engine` and an API's `ProtocolType` are unvalidated too. Route every new
* discriminator-keyed table through here.
*/
function lookupByType(table, key) {
	return Object.hasOwn(table, key) ? table[key] : void 0;
}
export { lookupByType };
