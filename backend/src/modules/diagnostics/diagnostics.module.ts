import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { ProviderDirectoryModule } from '../provider-directory/provider-directory.module';
import { LabBookingService } from './application/lab-booking.service';
import { LabSlotsService } from './application/lab-slots.service';
import { LabResultsService } from './application/lab-results.service';
import { HomeCollectionService } from './application/home-collection.service';
import { LabRecordsService } from './application/lab-records.service';
import { LAB_RECORDS_PORT } from './application/ports/inbound/lab-records.port';
import { LAB_PATIENT_ADDRESS_PORT } from './application/ports/patient-address.port';
import { LabPatientAddressAdapter } from './infrastructure/patient-address.adapter';
import { LabDiscoveryController, LabPortalController, PatientLabBookingsController } from './interface/diagnostics.controllers';

/**
 * Module 11 — Diagnostics & Lab Bookings (architecture/module-11-diagnostics-lab.md). Work 172
 * builds at-centre booking: a lab's capacity slots, patients booking one or more tests at a slot
 * with preparation acknowledged, cancelling, and the lab's booking list. The lab's workflow and
 * results (Work 173) and home sample collection by the lab's own collectors (Work 174) follow.
 */
@Module({
  imports: [IdentityModule, ProviderDirectoryModule],
  controllers: [LabPortalController, LabDiscoveryController, PatientLabBookingsController],
  providers: [LabSlotsService, LabBookingService, LabResultsService, HomeCollectionService, { provide: LAB_PATIENT_ADDRESS_PORT, useClass: LabPatientAddressAdapter }, { provide: LAB_RECORDS_PORT, useClass: LabRecordsService }],
  exports: [LabBookingService, LAB_RECORDS_PORT],
})
export class DiagnosticsModule {}
