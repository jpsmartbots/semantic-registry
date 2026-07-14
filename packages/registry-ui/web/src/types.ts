export type ObjectStatus = "draft" | "approved" | "deprecated";

export interface SourceMapping {
  platform: string;
  ref: string;
}

export interface ContextObject {
  id: string;
  type: string;
  label: string;
  definition: string;
  domain: string;
  owner: string;
  version: string;
  effective_date: string;
  status: ObjectStatus;
  synonyms: string[];
  counter_examples: string[];
  entities: string[];
  references: string[];
  target_platforms: string[];
  source_mappings: SourceMapping[];
  binding?: Binding;
}

export interface NamedExpr {
  name: string;
  expr: string;
  display_name?: string;
}

export interface DatabricksBinding {
  source?: string;
  filter?: string;
  dimensions?: NamedExpr[];
  joins?: unknown[];
  view?: string;
  measure?: NamedExpr;
}

export interface Binding {
  databricks?: DatabricksBinding;
}

export interface Problem {
  severity: "error" | "warning";
  code: string;
  message: string;
  objectId?: string;
  file?: string;
}

export interface Schema {
  types: string[];
  idPrefixes: Record<string, string>;
  folders: Record<string, string>;
  statuses: ObjectStatus[];
  platformSuggestions: string[];
}

export interface GitInfo {
  isRepo: boolean;
  branch: string | null;
  changedFiles: string[];
  hasRemote: boolean;
}

export interface ObjectSummary {
  id: string;
  type: string;
  label: string;
  version: string;
  owner: string;
  status: ObjectStatus;
  domain: string;
}

export interface RegistrySnapshot {
  config: { org: string; domains: string[] };
  git: GitInfo;
  objects: ObjectSummary[];
  problemCounts: { errors: number; warnings: number };
  problems: Problem[];
}

export interface ValidateResult {
  ok: boolean;
  issues: { path: (string | number)[]; message: string }[];
  problems: Problem[];
  affectedObjects: string[];
  affectedPlatforms: string[];
}

export interface GraphNode {
  id: string;
  label: string;
  domain: string;
  status: ObjectStatus;
  kind?: string;
}

export interface GraphEdge {
  id: string;
  label: string;
  subject: string;
  object: string;
  cardinality: string;
  status: ObjectStatus;
  kind?: string;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface CommitResult {
  ok: boolean;
  committed: boolean;
  pushed: boolean;
  branch: string | null;
  message?: string;
  output: string[];
}
