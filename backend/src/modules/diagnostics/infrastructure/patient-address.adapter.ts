import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/prisma/prisma.service';
import type { ILabPatientAddressPort, LabPatientAddress } from '../application/ports/patient-address.port';

/** Work 174: an in-process read of Module 02's `Address` (ADR-002), the owner in the `where`. */
@Injectable()
export class LabPatientAddressAdapter implements ILabPatientAddressPort {
  constructor(private readonly prisma: PrismaService) {}

  async addressOf(addressId: string, patientUserId: string): Promise<LabPatientAddress | null> {
    const a = await this.prisma.address.findFirst({
      where: { id: addressId, userId: patientUserId, deletedAt: null },
      select: { id: true, recipientName: true, recipientPhone: true, city: true, subcity: true, woreda: true, landmark: true, addressLine: true, lat: true, lng: true },
    });
    if (!a) return null;
    const { id, ...rest } = a;
    return { addressId: id, ...rest };
  }
}
