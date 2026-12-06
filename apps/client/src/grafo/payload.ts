// Lettura tollerante del payload `fub:graph` mandato dal provider (T10).

const QUERY = "query";
const QUERY_INVALID = "query_invalid";
const GROUP_QUERIES = "group_queries";

export interface GraphPayload {
  nodes: string[];
  edges: { from: string; to: string }[];
  modified: Record<string, number>;
  groups: Record<string, string>;
  local: { seed: string; depth: number; direction: string } | null;
  filter: {
    showOrphans: boolean;
    showAttachments: boolean;
    showTags: boolean;
    showMissing: boolean;
  };
  groupBy: "folder" | "tag" | "query" | "none";
  query: string;
  queryInvalid: boolean;
  groupQueries: string[];
  tags: ReadonlySet<string>;
  missing: ReadonlySet<string>;
  assets: ReadonlySet<string>;
}

export function readGraphPayload(payload: unknown): GraphPayload {
  const o = (payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}) as Record<string, unknown>;
  const nodes = Array.isArray(o.nodes)
    ? [...new Set(o.nodes.filter((n): n is string => typeof n === "string"))].sort()
    : [];
  const rawTimes =
    o.modified && typeof o.modified === "object" && !Array.isArray(o.modified)
      ? (o.modified as Record<string, unknown>)
      : {};
  const modified: Record<string, number> = Object.create(null);
  for (const id of nodes) {
    const raw = rawTimes[id];
    if (typeof raw !== "string" || !/^\d+$/.test(raw)) continue;
    const value = Number(raw);
    if (Number.isSafeInteger(value)) modified[id] = value;
  }
  const isEdge = (raw: unknown): raw is { from: string; to: string } => {
    if (!raw || typeof raw !== "object") return false;
    const e = raw as { from?: unknown; to?: unknown };
    return typeof e.from === "string" && typeof e.to === "string";
  };
  const edges = Array.isArray(o.edges) ? o.edges.filter(isEdge) : [];
  const known = new Set(nodes);
  const idsOf = (raw: unknown): Set<string> =>
    new Set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string" && known.has(id)) : []);
  const groups: Record<string, string> = Object.create(null);
  if (o.groups && typeof o.groups === "object" && !Array.isArray(o.groups)) {
    for (const [id, name] of Object.entries(o.groups as Record<string, unknown>)) {
      if (typeof name === "string" && name !== "") groups[id] = name;
    }
  }
  const rawLocal = o.local as { seed?: unknown; depth?: unknown; direction?: unknown } | undefined;
  const local =
    rawLocal && typeof rawLocal === "object" && typeof rawLocal.seed === "string"
      ? {
          seed: rawLocal.seed,
          depth: typeof rawLocal.depth === "number" ? rawLocal.depth : 1,
          direction: typeof rawLocal.direction === "string" ? rawLocal.direction : "both",
        }
      : null;
  const rawFilter = (o.filter && typeof o.filter === "object" ? o.filter : {}) as Record<string, unknown>;
  const groupBy =
    o.group_by === "tag" || o.group_by === "query" || o.group_by === "none" ? o.group_by : "folder";
  return {
    nodes,
    edges,
    modified,
    groups,
    local,
    filter: {
      showOrphans: rawFilter.show_orphans !== false,
      showAttachments: rawFilter.show_attachments === true,
      showTags: rawFilter.show_tags === true,
      showMissing: rawFilter.show_missing === true,
    },
    groupBy,
    query: typeof o[QUERY] === "string" ? o[QUERY] : "",
    queryInvalid: o[QUERY_INVALID] === true,
    groupQueries: Array.isArray(o[GROUP_QUERIES])
      ? (o[GROUP_QUERIES] as unknown[]).filter((q): q is string => typeof q === "string")
      : [],
    tags: idsOf(o.tags),
    missing: idsOf(o.missing),
    assets: idsOf(o.assets),
  };
}
