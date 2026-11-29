import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../../shared/audit/audit.service';
import { ApiException } from '../../../../shared/errors/api-exception';
import { PrismaService } from '../../../../shared/prisma/prisma.service';
import type { DoctorPrescriptionInput, DoctorPrescriptionResult, IDoctorPrescriptionPort } from '../../application/ports/inbound/doctor-prescription.port';

/** The catalogue name customers see. */
function productName(p: { nameEn: string | null; brandName: string | null; genericName: string | null }) {
  return p.nameEn?.trim() || p.brandName?.trim() || p.genericName?.trim() || 'Medicine';
}

/** Work 178: registers a doctor's e-prescription as an APPROVED prescription (see the port). */
@Injectable()
export class DoctorPrescriptionAdapter implements IDoctorPrescriptionPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async issue(input: DoctorPrescriptionInput): Promise<DoctorPrescriptionResult> {
    const ids = [...new Set(input.lines.map((l) => l.catalogProductId))];
    if (ids.length !== input.lines.length) throw ApiException.validation('Each medicine appears once.', { field: 'items' });
    const products = await this.prisma.product.findMany({ where: { id: { in: ids }, deletedAt: null, status: 'ACTIVE' } });
    const missing = ids.filter((id) => !products.some((p) => p.id === id));
    if (missing.length > 0) throw ApiException.notFound('A medicine is not in the catalogue.', { catalogProductIds: missing });
    const name = (id: string) => productName(products.find((p) => p.id === id)!);

    return this.prisma.$transaction(async (tx) => {
      const prescription = await tx.prescription.create({
        data: {
          customerUserId: input.customerUserId,
          status: 'APPROVED',
          doctorName: input.doctorName,
          issueDate: input.issuedAt,
          expiryDate: input.expiresAt,
          verifiedByUserId: input.doctorUserId,
          verifiedAt: input.issuedAt,
          issuedByDoctorId: input.doctorId,
        },
      });
      const lines = [];
      for (const l of input.lines) {
        const line = await tx.prescriptionLine.create({
          data: {
            prescriptionId: prescription.id,
            catalogProductId: l.catalogProductId,
            rawText: `${name(l.catalogProductId)} — ${l.instructions}`.slice(0, 1000),
            prescribedQuantity: l.quantity,
            refillsAllowed: l.refills,
            remainingDispensable: l.quantity * (1 + l.refills),
            isSingleUse: l.refills === 0,
          },
        });
        lines.push({ lineId: line.id, catalogProductId: l.catalogProductId, productName: name(l.catalogProductId), quantity: l.quantity, refills: l.refills, instructions: l.instructions });
      }
      await this.audit.record(
        {
          actorUserId: input.doctorUserId,
          action: 'PRESCRIPTION_DOCTOR_ISSUED',
          resourceType: 'Prescription',
          resourceId: prescription.id,
          context: { doctorId: input.doctorId, lines: lines.map((l) => ({ catalogProductId: l.catalogProductId, quantity: l.quantity, refills: l.refills })) },
        },
        tx,
      );
      return { prescriptionId: prescription.id, lines };
    });
  }
}
