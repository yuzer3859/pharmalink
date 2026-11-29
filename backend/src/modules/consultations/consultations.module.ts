import { Module } from '@nestjs/common';
import { DoctorsModule } from '../doctors/doctors.module';
import { PrescriptionMatchingModule } from '../prescription-matching/prescription-matching.module';
import { ConsultationService } from './application/consultation.service';
import { ConsultationController } from './interface/consultation.controllers';

/**
 * Module 12 — Consultation & Health Records (architecture/module-12-consultation-health-records.md).
 * Work 177 builds consultations for telemedicine appointments: the session, joining, the doctor
 * starting and ending it, chat with files, and versioned notes; Work 178 e-prescriptions into
 * Module 05. Video waits for a media provider; the health-records vault follows.
 */
@Module({
  imports: [DoctorsModule, PrescriptionMatchingModule],
  controllers: [ConsultationController],
  providers: [ConsultationService],
})
export class ConsultationsModule {}
