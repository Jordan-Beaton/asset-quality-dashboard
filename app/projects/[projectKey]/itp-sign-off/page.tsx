import { ItpSignOffPage } from "../../../../src/components/ItpSignOffPage";
import { ProjectWorkspaceNav } from "../../../../src/components/ProjectWorkspaceNav";
import { getProject } from "../../../../src/lib/projectRegistry";
import { serviceClient } from "../../../../src/lib/itpWorkflowServer";
import { warmProjectNames } from "../../../../src/lib/projectNamesServer";

export default async function Page({ params }: { params: Promise<{ projectKey: string }> }) {
  const { projectKey } = await params;
  try { await warmProjectNames(serviceClient()); } catch { /* the name then falls back to the key */ }
  const config = getProject(projectKey);
  return (
    <ItpSignOffPage
      projectKey={projectKey}
      projectLabel={config.label}
      nav={<ProjectWorkspaceNav projectKey={projectKey} active="itp-sign-off" />}
    />
  );
}
