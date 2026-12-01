import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { DeviceInfoDto } from './device-info.dto';

/** Work 195: `POST /auth/login/google` (module-01 §11.2). */
export class GoogleSignInDto {
  /** The ID token Google Identity Services gave the browser (its `credential`). */
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  idToken!: string;

  @ValidateNested()
  @Type(() => DeviceInfoDto)
  deviceInfo!: DeviceInfoDto;

  /** The app's language, kept when this sign-in creates the account. */
  @IsOptional()
  @IsIn(['am', 'en'])
  preferredLanguage?: 'am' | 'en';
}
