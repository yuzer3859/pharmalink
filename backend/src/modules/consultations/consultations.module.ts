import { Module } from '@nestjs/common';
import { DoctorsModule } from '../doctors/doctors.module';
import { PrescriptionMatchingModule } from '../prescription-matching/prescription-matching.module';
import { DiagnosticsModule } from '../diagnostics/diagnostics.module';
import { IdentityModule } from '../identity/identity.module';
import { HealthRecordsService } from './application/health-records.service';
import { DoctorRecordsController, HealthRecordsController } from './interface/health-records.controllers';
import { ConsultationService } from './application/consultation.service';
import { ConsultationController } from './interface/consultation.controllers';

/**
 * Module 12 — Consultation & Health Records (architecture/module-12-consultation-health-records.md).
 * Work 177 builds consultations for telemedicine appointments: the session, joining, the doctor
 * starting and ending it, chat with files, and versioned notes; Work 178 e-prescriptions into
 * Module 05; Work 179 the health-records vault with consent. Video waits for a media provider.
 */
@Module({
  imports: [DoctorsModule, PrescriptionMatchingModule, DiagnosticsModule, IdentityModule],
  controllers: [ConsultationController, HealthRecordsController, DoctorRecordsController],
  providers: [ConsultationService, HealthRecordsService],
})
export class ConsultationsModule {}
