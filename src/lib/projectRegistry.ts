export interface ProjectConfig {
  label: string;
  abbreviation: string;
  sequenceFloor: number;
  scopeOptions: string[];
  tabs: Array<"dashboard" | "itp" | "noi" | "noi-creator" | "review-points" | "inspection-records" | "reports" | "itp-sign-off" | "internal-itp" | "moc">;
}

export const projects: Record<string, ProjectConfig> = {
  "baltic-power": {
    label: "Baltic Power",
    abbreviation: "BLP",
    sequenceFloor: 0,
    scopeOptions: ["Trencher", "Barge"],
    tabs: ["dashboard", "itp", "noi", "noi-creator", "review-points", "inspection-records", "itp-sign-off", "internal-itp", "moc"],
  },
  "wadden-sea": {
    label: "Wadden Sea",
    abbreviation: "WSP",
    sequenceFloor: 3,
    scopeOptions: ["Trencher", "Barge"],
    tabs: ["dashboard", "itp", "noi", "noi-creator", "review-points", "inspection-records", "reports", "itp-sign-off", "internal-itp", "moc"],
  },
};

// The names people typed when they added each project ("MOG 2", "HVDC Link"), filled in from the shared project list on
// the page (useProjectRegistry) and on the server (projectNamesServer). Until then a name is worked out from the key.
const registered = new Map<string, { name: string; code: string | null }>();

export function setRegisteredProjects(list: Array<{ key: string; name: string; mocPrefix?: string | null }>) {
  registered.clear();
  list.forEach((item) => registered.set(item.key, { name: item.name, code: item.mocPrefix || null }));
}

export function getProject(key: string): ProjectConfig {
  const known = registered.get(key);
  return (
    projects[key] ?? {
      label: known?.name || key.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      abbreviation: known?.code || key.toUpperCase().slice(0, 3),
      sequenceFloor: 0,
      scopeOptions: [], // typed, with earlier entries offered (see the Scope field on the ITP pages)
      tabs: ["dashboard", "itp", "noi", "noi-creator", "review-points", "inspection-records", "itp-sign-off", "internal-itp", "moc"],
    }
  );
}
