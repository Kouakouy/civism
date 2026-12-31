import { Type } from 'class-transformer';
import {
  IsIn, IsInt, IsISO8601, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, IsUUID,
  Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { STATUSES, Status } from './workflow';

export class CreateReportDto {
  @IsUUID() categoryId!: string;
  @IsString() @MinLength(10) @MaxLength(1000) description!: string;
  @IsLatitude() @IsNumber() latitude!: number;
  @IsLongitude() @IsNumber() longitude!: number;
  @IsOptional() @IsNumber() @Min(0) accuracyMeters?: number;
}

export class FilterDto {
  @IsOptional() @IsIn(STATUSES) status?: Status;
  @IsOptional() @IsUUID() categoryId?: string;
}

export class ListDto extends FilterDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 20;
}

export class MapDto extends FilterDto {
  @IsString() bbox!: string;
}

export class TransitionDto {
  @IsIn(STATUSES) to!: Status;
  @IsOptional() @IsString() @MinLength(3) @MaxLength(500) publicMessage?: string;
  @IsOptional() @IsString() @MaxLength(1000) internalNote?: string;
}

export class AssignDto {
  @IsUUID() assigneeId!: string;
  @IsOptional() @IsString() @MaxLength(1000) internalNote?: string;
}

export class ReplyDto {
  @IsString() @MinLength(3) @MaxLength(500) message!: string;
}

export class PeriodDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days = 30;
}

export class PlanDto {
  @IsString() @MinLength(2) @MaxLength(80) team!: string;
  @IsISO8601() plannedAt!: string;
}
export class InterventionStatusDto {
  @IsIn(['PLANNED', 'IN_PROGRESS', 'DONE', 'CANCELLED']) status!: string;
}

export class EditDto {
  @IsString() @MinLength(10) @MaxLength(1000) description!: string;
}
export class FlagDto {
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}
