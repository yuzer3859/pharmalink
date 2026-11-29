import { Module } from '@nestjs/common';
import { DoctorsModule } from '../doctors/doctors.module';
import { ConsultationService } from './application/consultation.service';
import { ConsultationController } from './interface/consultation.controllers';

/**
 * Module 12 — Consultation & Health Records (architecture/module-12-consultation-health-records.md).
 * Work 177 builds consultations for telemedicine appointments: the session, joining, the doctor
 * starting and ending it, chat with files, and versioned notes. Video waits for a media provider;
 * e-prescriptions and the health-records vault follow.
 */
@Module({
  imports: [DoctorsModule],
  controllers: [ConsultationController],
  providers: [ConsultationService],
})
export class ConsultationsModule {}
