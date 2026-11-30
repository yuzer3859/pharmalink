import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../shared/audit/audit.service';
import { PrismaService } from '../../../shared/prisma/prisma.service';
import type { ConsultationAppointment, IDoctorConsultationPort } from './ports/inbound/doctor-consultation.port';

type DoctorRow = { id: string; userId: string; fullName: string; specialty: string | null; status: string; licenseExpiresAt: Date | null; deletedAt: Date | null; photoUrl: string | null };

const verified = (d: DoctorRow) => d.status === 'ACTIVE' && !d.deletedAt && (!d.licenseExpiresAt || d.licenseExpiresAt > new Date());
const doctorView = (d: DoctorRow): ConsultationAppointment['doctor'] => ({ doctorId: d.id, userId: d.userId, fullName: d.fullName, specialty: d.specialty, verified: verified(d), photoPath: d.photoUrl ? `/doctors/${d.id}/photo` : null });

/** Work 177: the appointments side of a consultation (see the port). */
@Injectable()
export class DoctorConsultationService implements IDoctorConsultationPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async appointment(appointmentId: string): Promise<ConsultationAppointment | null> {
    const row = await this.prisma.appointment.findUnique({ where: { id: appointmentId }, include: { doctor: true } });
    if (!row) return null;
    return {
      appointmentId: row.id,
      appointmentType: row.appointmentType as ConsultationAppointment['appointmentType'],
      status: row.status,
      scheduledStart: row.scheduledStart,
      scheduledEnd: row.scheduledEnd,
      patientUserId: row.patientUserId,
      doctor: doctorView(row.doctor as DoctorRow),
    };
  }

  async appointmentsOf(patientUserId: string): Promise<ConsultationAppointment[]> {
    const rows = await this.prisma.appointment.findMany({
      where: { patientUserId, status: { notIn: ['PENDING_PAYMENT', 'EXPIRED', 'RESCHEDULED'] } },
      include: { doctor: true },
      orderBy: { scheduledStart: 'desc' },
      take: 500,
    });
    return rows.map((row) => ({
      appointmentId: row.id,
      appointmentType: row.appointmentType as ConsultationAppointment['appointmentType'],
      status: row.status,
      scheduledStart: row.scheduledStart,
      scheduledEnd: row.scheduledEnd,
      patientUserId: row.patientUserId,
      doctor: doctorView(row.doctor as DoctorRow),
    }));
  }

  async doctorById(doctorId: string) {
    const d = await this.prisma.doctorProfile.findFirst({ where: { id: doctorId, deletedAt: null } });
    return d ? doctorView(d as DoctorRow) : null;
  }

  async doctorOfUser(userId: string) {
    const d = await this.prisma.doctorProfile.findFirst({ where: { userId, deletedAt: null } });
    return d ? doctorView(d as DoctorRow) : null;
  }

  markInProgress(appointmentId: string, doctorUserId: string) {
    return this.move(appointmentId, doctorUserId, ['CONFIRMED', 'CHECKED_IN'], 'IN_PROGRESS');
  }

  markCompleted(appointmentId: string, doctorUserId: string) {
    return this.move(appointmentId, doctorUserId, ['CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'], 'COMPLETED');
  }

  private async move(appointmentId: string, actorId: string, from: string[], to: 'IN_PROGRESS' | 'COMPLETED') {
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.appointment.findUnique({ where: { id: appointmentId }, select: { status: true } });
      if (!row || !from.includes(row.status)) return;
      const updated = await tx.appointment.updateMany({ where: { id: appointmentId, status: row.status }, data: { status: to } });
      if (updated.count !== 1) return;
      await tx.appointmentStatusHistory.create({ data: { appointmentId, fromStatus: row.status, toStatus: to, actorType: 'DOCTOR', actorId, reason: 'consultation' } });
      await this.audit.record({ actorUserId: actorId, action: `APPOINTMENT_${to}`, resourceType: 'Appointment', resourceId: appointmentId, context: { from: row.status, by: 'DOCTOR', via: 'consultation' } }, tx);
    });
  }
}
