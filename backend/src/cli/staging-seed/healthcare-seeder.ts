import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { INestApplicationContext } from '@nestjs/common';
import { AuditService } from '../../shared/audit/audit.service';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { DOCUMENT_STORAGE_PORT, documentRef, IDocumentStoragePort, parseDocumentRef } from '../../shared/storage/document-storage.port';
import { DoctorPhotoService } from '../../modules/doctors/application/doctor-photo.service';
import { DoctorRegistrationService } from '../../modules/admin/application/services/doctor-registration.service';
import { ProviderRegistrationService } from '../../modules/admin/application/services/provider-registration.service';
import { AvailabilityService } from '../../modules/doctors/application/availability.service';
import { DoctorService } from '../../modules/doctors/application/doctor.service';
import { LabSlotsService } from '../../modules/diagnostics/application/lab-slots.service';
import { localDate } from '../../modules/doctors/domain/slot-generation';
import { AccountStatus, PreferredLanguage, PrimaryRole } from '../../modules/identity/domain/enums';
import { IUserRepository, USER_REPOSITORY } from '../../modules/identity/domain/repositories/user.repository';
import { ProviderPortalService } from '../../modules/provider-directory/application/provider-portal.service';
import { SearchProjectorService } from '../../modules/search/application/search-projector.service';
import { HEALTHCARE_ACCOUNTS, HEALTHCARE_SEED_KEY, SEED_DOCTOR, SEED_HOSPITAL, SEED_LAB } from './healthcare-fixtures';
import { seedSampleDocument } from './sample-document';
import type { SeedSummary } from './staging-seeder';

const DAY_MS = 24 * 60 * 60 * 1000;
const LICENCE_VALIDITY_MS = 365 * DAY_MS;
const ALL_WEEK = [0, 1, 2, 3, 4, 5, 6];
const HOURS = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, openTime: '08:00', closeTime: '18:00', isClosed: false })).concat([{ weekday: 0, openTime: '09:00', closeTime: '13:00', isClosed: false }]);

/**
 * Work 183: builds the healthcare part of the staging baseline (see healthcare-fixtures.ts)
 * through the application's own services, as the rest of the staging seed does, so every audit
 * entry, event and invariant is what production would write:
 *  - the three sign-in accounts (direct creation, as the other fixtures: no OTP round trip);
 *  - the hospital and the lab, registered by the seed operator on a stored sample licence
 *    (Work 160), with a location, opening hours, departments (hospital) and tests (lab);
 *  - the lab's times at the centre and home-collection windows for the next two weeks (Works
 *    172, 174);
 *  - the doctor, registered on a stored sample licence (Work 166), practising at the hospital,
 *    with fees, video consultations on, and weekly availability (Work 167);
 *  - the search projections rebuilt, so all of it is findable at once.
 *
 * Idempotent: each step looks for what it would create and skips it, so a second run changes
 * nothing and writes no audit entry.
 */
export class HealthcareSeeder {
  private readonly prisma: PrismaService;
  private readonly users = new Map<string, string>();

  constructor(
    private readonly app: INestApplicationContext,
    private readonly operatorUserId: string,
    private readonly summary: SeedSummary,
    private readonly log: (line: string) => void,
  ) {
    this.prisma = app.get(PrismaService);
  }

  async run(): Promise<void> {
    for (const account of HEALTHCARE_ACCOUNTS) await this.ensureAccount(account.key, account.email);
    const hospitalId = await this.ensureProvider(SEED_HOSPITAL, this.users.get('hospitalAdmin')!);
    const labId = await this.ensureProvider(SEED_LAB, this.users.get('labAdmin')!);
    await this.ensureHospital(hospitalId);
    await this.ensureLab(labId);
    const changedDoctor = await this.ensureDoctor(hospitalId);
    if (this.summary.created.some((c) => c.startsWith('healthcare')) || changedDoctor) {
      await this.app.get(SearchProjectorService).reindexAll();
      this.note(true, 'healthcare search projections');
    }
  }

  private async ensureAccount(key: string, email: string): Promise<void> {
    const users = this.app.get<IUserRepository>(USER_REPOSITORY);
    const found = await users.findByEmail(email);
    if (found) {
      this.users.set(key, found.id);
      this.note(false, `healthcare account ${key}`);
      return;
    }
    // A verified customer: what a facility administrator and a doctor are before registration.
    const user = await users.create({ phone: null, email, passwordHash: null, primaryRole: PrimaryRole.CUSTOMER, status: AccountStatus.ACTIVE, preferredLanguage: PreferredLanguage.en });
    user.markEmailVerified();
    await users.save(user);
    const role = await this.prisma.role.findUniqueOrThrow({ where: { key: 'CUSTOMER' } });
    await this.prisma.userRole.create({ data: { userId: user.id, roleId: role.id, organizationId: null } });
    await this.audit('staging.seed.account_created', 'user', user.id, { fixture: key, seed: HEALTHCARE_SEED_KEY });
    this.users.set(key, user.id);
    this.note(true, `healthcare account ${key}`);
  }

  /** A provider registered and activated by the seed operator for its administrator (Work 160). */
  private async ensureProvider(fixture: typeof SEED_HOSPITAL | typeof SEED_LAB, adminUserId: string): Promise<string> {
    const existing = await this.prisma.healthcareProvider.findFirst({ where: { displayName: fixture.displayName } });
    if (existing) {
      this.note(false, `healthcare provider ${fixture.key}`);
      return existing.id;
    }
    const storageRef = await this.sampleDocument(adminUserId, 'facility licence');
    const { providerId } = await this.app.get(ProviderRegistrationService).register({
      actorUserId: this.operatorUserId,
      adminUserId,
      type: fixture.type,
      legalName: fixture.legalName,
      displayName: fixture.displayName,
      licenseNumber: fixture.licenseNumber,
      licenseExpiresOn: new Date(Date.now() + LICENCE_VALIDITY_MS).toISOString().slice(0, 10),
      documents: [{ kind: 'FACILITY_LICENSE', storageRef }],
      idempotencyKey: `${HEALTHCARE_SEED_KEY}:${fixture.key}`,
      ip: null,
    });
    this.note(true, `healthcare provider ${fixture.key}`);
    return providerId;
  }

  private async ensureHospital(providerId: string): Promise<void> {
    const adminUserId = this.users.get('hospitalAdmin')!;
    const portal = this.app.get(ProviderPortalService);
    if ((await this.prisma.providerLocation.count({ where: { providerId } })) === 0) {
      const location = await portal.createLocation(adminUserId, SEED_HOSPITAL.location);
      await portal.setHours(adminUserId, location.locationId, HOURS);
      await portal.setFacilities(adminUserId, location.locationId, ['Parking', 'Pharmacy', 'Wheelchair access']);
      this.note(true, 'healthcare hospital location');
    } else {
      this.note(false, 'healthcare hospital location');
    }
    for (const department of SEED_HOSPITAL.departments) {
      if (await this.prisma.department.findFirst({ where: { providerId, name: department.name } })) {
        this.note(false, `healthcare department ${department.name}`);
        continue;
      }
      await portal.createDepartment(adminUserId, department);
      this.note(true, `healthcare department ${department.name}`);
    }
  }

  private async ensureLab(providerId: string): Promise<void> {
    const adminUserId = this.users.get('labAdmin')!;
    const portal = this.app.get(ProviderPortalService);
    let location = await this.prisma.providerLocation.findFirst({ where: { providerId } });
    if (!location) {
      const created = await portal.createLocation(adminUserId, SEED_LAB.location);
      await portal.setHours(adminUserId, created.locationId, HOURS);
      location = await this.prisma.providerLocation.findUniqueOrThrow({ where: { id: created.locationId } });
      this.note(true, 'healthcare lab location');
    } else {
      this.note(false, 'healthcare lab location');
    }
    for (const service of SEED_LAB.services) {
      if (await this.prisma.serviceOffering.findFirst({ where: { providerId, name: service.name } })) {
        this.note(false, `healthcare test ${service.code}`);
        continue;
      }
      await portal.createService(adminUserId, { ...service, isAvailable: true });
      this.note(true, `healthcare test ${service.code}`);
    }

    // Times from today for two weeks, only when the lab has none ahead (so a rerun writes nothing).
    const slots = this.app.get(LabSlotsService);
    const fromDate = localDate(new Date());
    const toDate = localDate(new Date(Date.now() + (SEED_LAB.days - 1) * DAY_MS));
    for (const [mode, batches] of [['AT_CENTER', [SEED_LAB.centreTimes]], ['HOME_COLLECTION', SEED_LAB.homeWindows]] as const) {
      if (await this.prisma.diagnosticSlot.count({ where: { providerId, mode, startAt: { gt: new Date() } } })) {
        this.note(false, `healthcare lab times ${mode}`);
        continue;
      }
      for (const batch of batches) await slots.createSlots(adminUserId, { locationId: location.id, fromDate, toDate, weekdays: ALL_WEEK, mode, ...batch });
      this.note(true, `healthcare lab times ${mode}`);
    }
  }

  /** The doctor, practising at the hospital; true when anything was created. */
  private async ensureDoctor(hospitalId: string): Promise<boolean> {
    const doctorUserId = this.users.get('doctor')!;
    const doctorEmail = HEALTHCARE_ACCOUNTS.find((a) => a.key === 'doctor')!.email;
    let changed = false;
    let doctor = await this.prisma.doctorProfile.findFirst({ where: { userId: doctorUserId } });
    if (!doctor) {
      const storageRef = await this.sampleDocument(doctorUserId, 'medical licence');
      await this.app.get(DoctorRegistrationService).register({
        actorUserId: this.operatorUserId,
        userId: doctorUserId,
        fullName: SEED_DOCTOR.fullName,
        specialty: SEED_DOCTOR.specialty,
        licenseNumber: SEED_DOCTOR.licenseNumber,
        licenseExpiresOn: new Date(Date.now() + LICENCE_VALIDITY_MS).toISOString().slice(0, 10),
        documents: [{ kind: 'MEDICAL_LICENSE', storageRef }],
        ip: null,
      });
      await this.app.get(DoctorService).updateOwnProfile(doctorUserId, SEED_DOCTOR.profile);
      doctor = await this.prisma.doctorProfile.findFirstOrThrow({ where: { userId: doctorUserId } });
      this.note(true, 'healthcare doctor');
      changed = true;
    } else {
      this.note(false, 'healthcare doctor');
    }

    // Work 189: her profile photo (a free-licence picture, see assets/CREDITS.md).
    if (!doctor.photoUrl) {
      const storage = this.storageOrNull();
      if (storage?.available) {
        const ref = documentRef('doctor-photo', doctor.id, randomUUID());
        await storage.put(parseDocumentRef(ref)!, 'image/jpeg', readFileSync(join(__dirname, 'assets', 'doctor-hana.jpg')));
        await this.app.get(DoctorPhotoService).setPhoto(doctorUserId, ref);
        this.note(true, 'healthcare doctor photo');
        changed = true;
      }
    } else {
      this.note(false, 'healthcare doctor photo');
    }

    if (!(await this.prisma.doctorAffiliation.findFirst({ where: { doctorId: doctor.id, providerId: hospitalId } }))) {
      const department = await this.prisma.department.findFirst({ where: { providerId: hospitalId, name: 'General medicine' } });
      await this.app.get(DoctorService).addFacilityDoctor(this.users.get('hospitalAdmin')!, { identifier: doctorEmail, departmentId: department?.id, roleTitle: SEED_DOCTOR.roleTitle });
      this.note(true, 'healthcare doctor at the hospital');
      changed = true;
    } else {
      this.note(false, 'healthcare doctor at the hospital');
    }

    if ((await this.prisma.availabilityRule.count({ where: { doctorId: doctor.id } })) === 0) {
      const location = await this.prisma.providerLocation.findFirstOrThrow({ where: { providerId: hospitalId } });
      const availability = this.app.get(AvailabilityService);
      for (const rule of SEED_DOCTOR.rules) {
        for (const weekday of rule.weekdays) {
          await availability.addRule(doctorUserId, {
            type: 'RECURRING',
            weekday,
            startTime: rule.startTime,
            endTime: rule.endTime,
            slotDurationMinutes: rule.slotDurationMinutes,
            appointmentType: rule.appointmentType,
            ...(rule.atHospital ? { providerLocationId: location.id } : {}),
          });
        }
      }
      this.note(true, 'healthcare doctor availability');
      changed = true;
    } else {
      this.note(false, 'healthcare doctor availability');
    }
    return changed;
  }

  private storageOrNull(): IDocumentStoragePort | null {
    try {
      return this.app.get<IDocumentStoragePort>(DOCUMENT_STORAGE_PORT, { strict: false });
    } catch {
      return null;
    }
  }

  private async sampleDocument(ownerId: string, title: string): Promise<string> {
    return seedSampleDocument(this.storageOrNull(), ownerId, title, `seed://staging/${ownerId}/${randomUUID()}`);
  }

  private async audit(action: string, resourceType: string, resourceId: string, context: Record<string, unknown>) {
    await this.app.get(AuditService).record({ actorUserId: this.operatorUserId, action, resourceType, resourceId, context });
  }

  private note(created: boolean, what: string) {
    (created ? this.summary.created : this.summary.existing).push(what);
    this.log(`${created ? 'created' : 'exists '} ${what}`);
  }
}
