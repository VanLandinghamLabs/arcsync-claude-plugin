// ../core/dist/graph/multimap.js
/** Appends `value` to the list under `key`, creating the list on first use. */
function pushTo(map, key, value) {
	const list = map.get(key);
	if (list) list.push(value);
	else map.set(key, [value]);
}
/** Adds `value` to the set under `key`, creating the set on first use. */
function addTo(map, key, value) {
	const set = map.get(key);
	if (set) set.add(value);
	else map.set(key, /* @__PURE__ */ new Set([value]));
}
export { addTo, pushTo };
