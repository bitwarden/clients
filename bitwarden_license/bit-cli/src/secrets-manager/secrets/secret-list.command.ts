import { ProjectService, SecretService } from "@bitwarden/bit-sm";
import { Response } from "@bitwarden/cli/models/response";
import { ListResponse } from "@bitwarden/cli/models/response/list.response";

import { ServiceContainer } from "../../service-container";
import { SmSecretResponse } from "../models/sm-secret.response";
import {
  isInSmOrganization,
  parseSmId,
  SmOrganization,
  smErrorResponse,
  smNotFoundResponse,
} from "../sm-command.utils";

import {
  filterSmSecretsByExpiration,
  parseSmSecretExpirationFilter,
  SmSecretExpirationFilterInput,
} from "./sm-secret-expiration";

export class SecretListCommand {
  constructor(
    private secretService: SecretService,
    private projectService: ProjectService,
  ) {}

  async run(
    org: SmOrganization,
    projectId?: string,
    expiration?: SmSecretExpirationFilterInput,
  ): Promise<Response> {
    let parsedProjectId: string | undefined;
    if (projectId != null) {
      const project = parseSmId(projectId, "projectid");
      if (project.error) {
        return project.error;
      }
      parsedProjectId = project.id;
    }
    const parsedFilter = parseSmSecretExpirationFilter(expiration);
    if (parsedFilter.error) {
      return parsedFilter.error;
    }

    try {
      if (parsedProjectId != null) {
        const view = await this.projectService.getByProjectId(parsedProjectId, true);
        if (!isInSmOrganization(view, org)) {
          return smNotFoundResponse("project");
        }
      }
      const secrets =
        parsedProjectId != null
          ? await this.secretService.getSecretsByProject(org.organizationId, parsedProjectId)
          : await this.secretService.getSecrets(org.organizationId);
      const matching = filterSmSecretsByExpiration(secrets, parsedFilter.filter);
      return Response.success(new ListResponse(matching.map((s) => new SmSecretResponse(s))));
    } catch (e) {
      return smErrorResponse(e, parsedProjectId != null ? "project" : "organization");
    }
  }

  static create(serviceContainer: ServiceContainer) {
    return new SecretListCommand(serviceContainer.secretService, serviceContainer.projectService);
  }
}
