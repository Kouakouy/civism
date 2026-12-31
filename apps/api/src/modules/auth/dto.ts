import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';

export class RequestOtpDto {
  @ApiProperty({ example: '2250700000000' })
  @Matches(/^225(01|05|07)\d{8}$/, { message: 'Numéro mobile ivoirien attendu (225 suivi de 10 chiffres)' })
  phone!: string;
}

export class VerifyOtpDto extends RequestOtpDto {
  @ApiProperty({ example: '480259' })
  @Matches(/^\d{6}$/)
  code!: string;
}

export class RefreshDto {
  @ApiProperty()
  @IsString()
  @MaxLength(200)
  refreshToken!: string;
}

export class TotpDto {
  @Matches(/^\d{6}$/)
  code!: string;
}

export class ProfileDto {
  @IsString()
  @MaxLength(60)
  name!: string;
}
