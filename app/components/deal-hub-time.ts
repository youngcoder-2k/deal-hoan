import { cache } from "react";

// A feed can be hours old. Use one server timestamp per request for the first
// render and hydration, then let each tab's live clock take over.
export const getDealHubTime = cache(() => Date.now());
