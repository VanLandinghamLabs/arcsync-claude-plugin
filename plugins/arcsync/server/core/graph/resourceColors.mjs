import "./resourceCategory.mjs";
import "./types.mjs";
// ../core/dist/graph/resourceColors.js
/** One palette per `ResourceCategory`; `generic` draws `DEFAULT_COLOR`. */
var CATEGORY_COLORS = {
	networking: {
		bg: "#fed7aa",
		border: "#ea580c",
		darkBg: "#7c2d12",
		darkBorder: "#fb923c"
	},
	compute: {
		bg: "#e0f2fe",
		border: "#0284c7",
		darkBg: "#0c4a6e",
		darkBorder: "#38bdf8"
	},
	storage: {
		bg: "#dcfce7",
		border: "#16a34a",
		darkBg: "#14532d",
		darkBorder: "#4ade80"
	},
	security: {
		bg: "#f3e8ff",
		border: "#9333ea",
		darkBg: "#3b0764",
		darkBorder: "#c084fc"
	},
	messaging: {
		bg: "#fef9c3",
		border: "#ca8a04",
		darkBg: "#5c4a06",
		darkBorder: "#facc15"
	},
	events: {
		bg: "#fce7f3",
		border: "#db2777",
		darkBg: "#831843",
		darkBorder: "#ec4899"
	},
	infra: {
		bg: "#fafaf9",
		border: "#a8a29e",
		darkBg: "#292524",
		darkBorder: "#a8a29e"
	}
};
CATEGORY_COLORS.networking, CATEGORY_COLORS.security;
export { CATEGORY_COLORS };
