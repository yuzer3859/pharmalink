import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { ALLOWED_DOCUMENT_CONTENT_TYPES } from '../../../shared/storage/document-storage.port';
import { RequirePermissions } from '../../../shared/rbac/permissions.decorator';
import { AuthenticatedPrincipal } from '../../../shared/rbac/rbac.types';
import { CurrentUser } from '../../identity/interface/decorators/current-user.decorator';
import { ConsultationService } from '../application/consultation.service';

export class MessagesQueryDto {
  @IsOptional() @IsDateString() after?: string;
}

export class SendMessageDto {
  @IsOptional() @IsString() @MaxLength(2000) body?: string;
  @IsOptional() @IsString() @MaxLength(512) @Matches(/^doc:/, { message: 'attachmentRef must be an uploaded file.' }) attachmentRef?: string;
}

export class AttachmentUploadDto {
  @IsIn([...ALLOWED_DOCUMENT_CONTENT_TYPES]) contentType!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(10 * 1024 * 1024) bytes!: number;
}

export class PrescriptionItemDto {
  @IsUUID() catalogProductId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) quantity!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(5) refills?: number;
  @IsString() @Length(3, 300) instructions!: string;
}

export class IssuePrescriptionDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PrescriptionItemDto) items!: PrescriptionItemDto[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) validDays?: number;
}

export class NotesDto {
  @IsOptional() @IsString() @MaxLength(1000) diagnosis?: string;
  @IsOptional() @IsString() @MaxLength(8000) notes?: string;
  @IsOptional() @IsString() @MaxLength(4000) advice?: string;
}

/**
 * Work 177: consultations for telemedicine appointments (module-12 §9.1), for the appointment's
 * patient and doctor only (`consultation:join:own`; anyone else gets 404).
 *
 *     POST /consultations/appointments/:appointmentId     open (or create) the appointment's consultation
 *     GET  /consultations/:id                             the session, notes (doctor) or summary (patient, after the end)
 *     POST /consultations/:id/join                        from 15 minutes before
 *     POST /consultations/:id/start | /end                the doctor
 *     POST /consultations/:id/token                       Work 191: the Jitsi Meet room link (VIDEO_PROVIDER=jitsi), else 503 VIDEO_UNAVAILABLE
 *     GET  /consultations/:id/messages?after              chat, oldest first
 *     POST /consultations/:id/messages                    { body?, attachmentRef? }
 *     POST /consultations/:id/attachments/uploads         { contentType, bytes } → signed upload
 *     POST /consultations/:id/messages/:messageId/attachment-link
 *     POST /consultations/:id/notes                       { diagnosis?, notes?, advice? } → a new version (the doctor)
 *     POST /consultations/:id/e-prescriptions             { items: [{ catalogProductId, quantity, refills?, instructions }], validDays? } (Work 178)
 */
@Controller('consultations')
@RequirePermissions('consultation:join:own')
export class ConsultationController {
  constructor(private readonly consultations: ConsultationService) {}

  @Post('appointments/:appointmentId')
  @HttpCode(HttpStatus.OK)
  open(@CurrentUser() user: AuthenticatedPrincipal, @Param('appointmentId', new ParseUUIDPipe()) appointmentId: string) {
    return this.consultations.forAppointment(user.userId, appointmentId);
  }

  @Get(':sessionId')
  get(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string) {
    return this.consultations.view(user.userId, sessionId);
  }

  @Post(':sessionId/join')
  @HttpCode(HttpStatus.OK)
  join(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string) {
    return this.consultations.join(user.userId, sessionId);
  }

  @Post(':sessionId/start')
  @HttpCode(HttpStatus.OK)
  start(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string) {
    return this.consultations.start(user.userId, sessionId);
  }

  @Post(':sessionId/end')
  @HttpCode(HttpStatus.OK)
  end(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string) {
    return this.consultations.end(user.userId, sessionId);
  }

  @Post(':sessionId/token')
  @HttpCode(HttpStatus.OK)
  token(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string, @Req() req: Request) {
    return this.consultations.videoToken(user.userId, sessionId, req.ip ?? null);
  }

  @Get(':sessionId/messages')
  messages(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string, @Query() dto: MessagesQueryDto) {
    return this.consultations.messages(user.userId, sessionId, dto.after ? new Date(dto.after) : undefined).then((items) => ({ items }));
  }

  @Post(':sessionId/messages')
  @HttpCode(HttpStatus.CREATED)
  send(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string, @Body() dto: SendMessageDto) {
    return this.consultations.send(user.userId, sessionId, dto);
  }

  @Post(':sessionId/attachments/uploads')
  @HttpCode(HttpStatus.CREATED)
  upload(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string, @Body() dto: AttachmentUploadDto) {
    return this.consultations.requestAttachmentUpload(user.userId, sessionId, dto.contentType, dto.bytes);
  }

  @Post(':sessionId/messages/:messageId/attachment-link')
  @HttpCode(HttpStatus.OK)
  attachment(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
    @Param('messageId', new ParseUUIDPipe()) messageId: string,
    @Req() req: Request,
  ) {
    return this.consultations.attachmentLink(user.userId, sessionId, messageId, req.ip ?? null);
  }

  @Post(':sessionId/e-prescriptions')
  @HttpCode(HttpStatus.CREATED)
  prescribe(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string, @Body() dto: IssuePrescriptionDto) {
    return this.consultations.issuePrescription(user.userId, sessionId, dto);
  }

  @Post(':sessionId/notes')
  @HttpCode(HttpStatus.CREATED)
  notes(@CurrentUser() user: AuthenticatedPrincipal, @Param('sessionId', new ParseUUIDPipe()) sessionId: string, @Body() dto: NotesDto) {
    return this.consultations.saveNotes(user.userId, sessionId, dto);
  }
}
