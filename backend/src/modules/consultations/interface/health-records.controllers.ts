import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { ALLOWED_DOCUMENT_CONTENT_TYPES } from '../../../shared/storage/document-storage.port';
import { RequirePermissions } from '../../../shared/rbac/permissions.decorator';
import { AuthenticatedPrincipal } from '../../../shared/rbac/rbac.types';
import { CurrentUser } from '../../identity/interface/decorators/current-user.decorator';
import { HealthRecordsService, RECORD_TYPES, type RecordKind } from '../application/health-records.service';

const RECORD_ID = /^(upload|lab-result):[0-9a-f-]{36}$/;

export class TimelineQueryDto {
  @IsOptional() @IsIn([...RECORD_TYPES]) type?: RecordKind;
}

export class RecordUploadDto {
  @IsIn([...ALLOWED_DOCUMENT_CONTENT_TYPES]) contentType!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(10 * 1024 * 1024) bytes!: number;
}

export class AddDocumentDto {
  @IsString() @MaxLength(512) @Matches(/^doc:/, { message: 'storageRef must be an uploaded file.' }) storageRef!: string;
  @IsString() @Length(2, 160) title!: string;
  @IsOptional() @IsString() @MaxLength(1000) summary?: string;
  @IsOptional() @IsDateString() occurredOn?: string;
}

export class FileLinkDto {
  @Matches(RECORD_ID, { message: 'recordId must be a file record.' }) recordId!: string;
}

export class GrantConsentDto {
  @IsUUID() doctorId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique() @IsIn([...RECORD_TYPES], { each: true }) recordTypes!: RecordKind[];
  @Type(() => Number) @IsInt() @Min(1) @Max(90) days!: number;
}

export class DataRequestDto {
  @IsIn(['EXPORT', 'DELETE']) type!: 'EXPORT' | 'DELETE';
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

/**
 * Work 179: a patient's health records (module-12 §9.2, §9.3), with `records:manage:own`.
 *
 *     GET    /records/timeline?type                   newest first, from every source
 *     POST   /records/uploads                         { contentType, bytes } → signed upload
 *     POST   /records/documents                       { storageRef, title, summary?, occurredOn? }
 *     DELETE /records/documents/:id
 *     POST   /records/files/link                      { recordId: upload:… | lab-result:… } → 5-minute link, logged
 *     GET    /records/consents                        who I share with
 *     POST   /records/consents                        { doctorId, recordTypes, days 1–90 }
 *     POST   /records/consents/:id/revoke
 *     GET    /records/access-log                      when doctors looked
 *     GET    /records/data-requests  POST { type: EXPORT | DELETE, note? }
 */
@Controller('records')
@RequirePermissions('records:manage:own')
export class HealthRecordsController {
  constructor(private readonly records: HealthRecordsService) {}

  @Get('timeline')
  timeline(@CurrentUser() user: AuthenticatedPrincipal, @Query() dto: TimelineQueryDto) {
    return this.records.timeline(user.userId, dto.type).then((items) => ({ items }));
  }

  @Post('uploads')
  @HttpCode(HttpStatus.CREATED)
  upload(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: RecordUploadDto) {
    return this.records.requestUpload(user.userId, dto.contentType, dto.bytes);
  }

  @Post('documents')
  @HttpCode(HttpStatus.CREATED)
  add(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: AddDocumentDto) {
    return this.records.addDocument(user.userId, { ...dto, occurredOn: dto.occurredOn ? new Date(dto.occurredOn) : undefined });
  }

  @Delete('documents/:recordId')
  remove(@CurrentUser() user: AuthenticatedPrincipal, @Param('recordId', new ParseUUIDPipe()) recordId: string) {
    return this.records.removeDocument(user.userId, recordId);
  }

  @Post('files/link')
  @HttpCode(HttpStatus.OK)
  link(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: FileLinkDto, @Req() req: Request) {
    return this.records.fileLink(user.userId, dto.recordId, req.ip ?? null);
  }

  @Get('consents')
  consents(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.records.consents(user.userId).then((items) => ({ items }));
  }

  @Post('consents')
  @HttpCode(HttpStatus.CREATED)
  grant(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: GrantConsentDto) {
    return this.records.grant(user.userId, dto);
  }

  @Post('consents/:consentId/revoke')
  @HttpCode(HttpStatus.OK)
  revoke(@CurrentUser() user: AuthenticatedPrincipal, @Param('consentId', new ParseUUIDPipe()) consentId: string) {
    return this.records.revoke(user.userId, consentId);
  }

  @Get('access-log')
  accessLog(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.records.accessLog(user.userId).then((items) => ({ items }));
  }

  @Get('data-requests')
  dataRequests(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.records.dataRequests(user.userId).then((items) => ({ items }));
  }

  @Post('data-requests')
  @HttpCode(HttpStatus.CREATED)
  dataRequest(@CurrentUser() user: AuthenticatedPrincipal, @Body() dto: DataRequestDto) {
    return this.records.dataRequest(user.userId, dto);
  }
}

/**
 * Work 179: a doctor reads the records patients share with them (module-12 §9.4), with
 * `records:read:shared`. Every read is logged; without an active share it is refused
 * (`RECORD_CONSENT_REQUIRED`).
 *
 *     GET  /doctor/records/patients
 *     GET  /doctor/records/patients/:patientUserId/timeline
 *     POST /doctor/records/patients/:patientUserId/files/link   { recordId }
 */
@Controller('doctor/records')
@RequirePermissions('records:read:shared')
export class DoctorRecordsController {
  constructor(private readonly records: HealthRecordsService) {}

  @Get('patients')
  patients(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.records.sharedWithMe(user.userId).then((items) => ({ items }));
  }

  @Get('patients/:patientUserId/timeline')
  timeline(@CurrentUser() user: AuthenticatedPrincipal, @Param('patientUserId', new ParseUUIDPipe()) patientUserId: string, @Req() req: Request) {
    return this.records.doctorTimeline(user.userId, patientUserId, req.ip ?? null);
  }

  @Post('patients/:patientUserId/files/link')
  @HttpCode(HttpStatus.OK)
  link(@CurrentUser() user: AuthenticatedPrincipal, @Param('patientUserId', new ParseUUIDPipe()) patientUserId: string, @Body() dto: FileLinkDto, @Req() req: Request) {
    return this.records.doctorFileLink(user.userId, patientUserId, dto.recordId, req.ip ?? null);
  }
}
