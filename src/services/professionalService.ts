import {teamAccount} from "./accountService.js";
import {insertOrganizationUser} from "../repositories/userRepository.js";
import { randomUUID } from "node:crypto";
import { getDatabasePool, withTransaction } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import { listAccessProfiles, replaceProfessionalAccessProfiles } from "../repositories/accessProfileRepository.js";
import * as professionalRepository from "../repositories/professionalRepository.js";
import * as serviceRepository from "../repositories/serviceRepository.js";

type CreateProfessionalInput = Partial<Pick<professionalRepository.Professional, "namePrefix">> & {
  displayName: string;
  color: string;
  serviceIds: string[];
  profileIds?: string[];
  login?: { email: string; hash: string; code?:string };
};

export async function createProfessional(organizationId: string, input: CreateProfessionalInput) {
  const database = getDatabasePool();
  if (await serviceRepository.countServicesOwned(database, organizationId, input.serviceIds) !== input.serviceIds.length) {
    throw new AppError(400, "INVALID_SERVICE", "One or more services do not belong to this organization.");
  }
  const professionalId = randomUUID();
  await withTransaction(database, async (connection) => {
    const profileIds = [...new Set(input.profileIds ?? [])];
    if (profileIds.length) {
      const ownProfiles = new Set((await listAccessProfiles(connection, organizationId)).map(({ id }) => id));
      if (profileIds.some((id) => !ownProfiles.has(id))) {
        throw new AppError(400, "INVALID_ACCESS_PROFILE", "Algunos perfiles de acceso no pertenecen a esta empresa.");
      }
    }
    let userId: string | null = null;
    if (input.login) {
      userId = randomUUID();
      const accountId = await teamAccount(connection,input.login.email,input.login.hash,input.login.code);
      await insertOrganizationUser(connection,{id:userId,organizationId,fullName:input.displayName,accountId,role:"professional"});
    }
    await professionalRepository.createProfessional(connection, { id: professionalId, organizationId, userId, userEmail: input.login?.email ?? null, displayName: input.displayName, color: input.color, active: true, namePrefix: input.namePrefix });
    await professionalRepository.replaceServices(connection, professionalId, input.serviceIds);
    if (profileIds.length) await replaceProfessionalAccessProfiles(connection, organizationId, professionalId, profileIds);
  });
  return professionalId;
}

export async function setProfessionalServices(organizationId: string, professionalId: string, serviceIds: string[]): Promise<void> {
  const database = getDatabasePool();
  const professional = await professionalRepository.findProfessional(database, organizationId, professionalId);
  if (!professional) throw new AppError(404, "PROFESSIONAL_NOT_FOUND", "Professional not found.");
  if (!professional.active) throw new AppError(409, "PROFESSIONAL_INACTIVE", "Archived professionals cannot be assigned services.");
  if (await serviceRepository.countServicesOwned(database, organizationId, serviceIds) !== serviceIds.length) throw new AppError(400, "INVALID_SERVICE", "One or more services do not belong to this organization.");
  const services = await Promise.all(serviceIds.map((id) => serviceRepository.findService(database, organizationId, id)));
  if (services.some((service) => !service?.active)) throw new AppError(409, "SERVICE_INACTIVE", "Archived services cannot be assigned to professionals.");
  await professionalRepository.replaceServices(database, professionalId, serviceIds);
}
