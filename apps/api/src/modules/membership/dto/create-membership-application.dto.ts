
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const MEMBERSHIP_TITLES = ['Professor', 'Doctor'] as const;

const SEX_OPTIONS = ['Male', 'Female'] as const;

const ANNUAL_FEE_CATEGORIES = [
  'Regular',
  'Associate Member',
  'Life Member',
  'Donor Member',
] as const;

const PROFESSIONAL_LEVELS = [
  'General Practitioner',
  'Resident',
  'Specialist',
  'Fellow',
  'Sub Specialist',
] as const;

const AREAS_OF_PRACTICE = [
  'Sub-specialist',
  'Specialist',
  'Resident',
  'General Practitionner',
  'Health Officer',
  'Nurse',
  'Midwife',
  'Medical Student',
  'Other',
] as const;

const EMPLOYMENT_STATUSES = [
  'Governmental',
  'NGO',
  'Private',
  'Self Employed',
  'Unemployed',
  'Other',
] as const;

export class CreateMembershipApplicationDto {
  @ApiProperty({ example: 'membership-type-id' })
  @IsString()
  @IsNotEmpty()
  membershipTypeId!: string;

  @ApiProperty({ enum: MEMBERSHIP_TITLES, example: 'Doctor' })
  @Transform(trimString)
  @IsIn(MEMBERSHIP_TITLES)
  title!: (typeof MEMBERSHIP_TITLES)[number];

  @ApiProperty({ example: 'Abebe' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName!: string;

  @ApiPropertyOptional({ example: 'Kebede' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  middleName?: string;

  @ApiProperty({ example: 'Bekele' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName!: string;

  @ApiPropertyOptional({
    example: '1985-06-15',
    description: 'Date of birth in ISO 8601 date format.',
  })
  @Transform(trimString)
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @ApiProperty({ enum: SEX_OPTIONS, example: 'Male' })
  @Transform(trimString)
  @IsIn(SEX_OPTIONS)
  sex!: (typeof SEX_OPTIONS)[number];

  @ApiProperty({ example: 'Married' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  maritalStatus!: string;

  @ApiProperty({ example: '+251911234567' })
  @Transform(trimString)
  @IsString()
  @Matches(/^[+\d][\d\s().-]{6,29}$/)
  phone!: string;

  @ApiProperty({ example: 'abebe@example.com' })
  @Transform(trimString)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiPropertyOptional({ example: 'Bole, Road 1' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  addressLine1?: string;

  @ApiPropertyOptional({ example: 'Addis Ababa' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({ example: 'Oromia' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  region?: string;

  @ApiPropertyOptional({ example: '1000' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string;

  @ApiPropertyOptional({ example: 'Ethiopia' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  country?: string;

  @ApiProperty({
    enum: ANNUAL_FEE_CATEGORIES,
    required: false,
    description:
      'Separate from membershipTypeId. Select the annual fee category, if applicable.',
  })
  @Transform(trimString)
  @IsOptional()
  @IsIn(ANNUAL_FEE_CATEGORIES)
  annualMembershipFeeCategory?:
    | (typeof ANNUAL_FEE_CATEGORIES)[number];

  @ApiPropertyOptional({
    enum: PROFESSIONAL_LEVELS,
    description:
      'Required when annualMembershipFeeCategory is Regular.',
  })
  @ValidateIf(
    (dto: CreateMembershipApplicationDto) =>
      dto.annualMembershipFeeCategory === 'Regular',
  )
  @Transform(trimString)
  @IsIn(PROFESSIONAL_LEVELS)
  professionalLevel?: (typeof PROFESSIONAL_LEVELS)[number];

  @ApiProperty({
    enum: AREAS_OF_PRACTICE,
    example: 'Specialist',
  })
  @Transform(trimString)
  @IsIn(AREAS_OF_PRACTICE)
  areaOfPractice!: (typeof AREAS_OF_PRACTICE)[number];

  @ApiPropertyOptional({
    example: 'Cardiology',
    description:
      'Required when areaOfPractice is Sub-specialist.',
  })
  @ValidateIf(
    (dto: CreateMembershipApplicationDto) =>
      dto.areaOfPractice === 'Sub-specialist',
  )
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  specialty?: string;

  @ApiProperty({ example: 'Clinical' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  professionalCategory!: string;

  @ApiProperty({
    enum: EMPLOYMENT_STATUSES,
    example: 'Governmental',
  })
  @Transform(trimString)
  @IsIn(EMPLOYMENT_STATUSES)
  employmentStatus!: (typeof EMPLOYMENT_STATUSES)[number];

  @ApiPropertyOptional({ example: 'ET-12345' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  professionalId?: string;

  @ApiPropertyOptional({ example: 'Oromia General Hospital' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  institution?: string;

  @ApiPropertyOptional({
    example: 'I would like to apply for membership.',
  })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  applicantNotes?: string;
}
