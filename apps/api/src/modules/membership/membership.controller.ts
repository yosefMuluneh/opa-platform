import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiConsumes,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  Throttle,
  ThrottlerGuard,
} from '@nestjs/throttler';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Request } from 'express';

import { Public } from '../../common/decorators/public.decorator';
import { CreateMembershipApplicationDto } from './dto/create-membership-application.dto';
import {
  MAX_RECEIPT_SIZE,
  type MembershipUploadFiles,
  validateMembershipUploads,
} from './membership-upload.util';
import { MembershipService } from './membership.service';

@ApiTags('membership')
@Public()
@Controller('membership')
export class MembershipController {
  constructor(
    private readonly membershipService: MembershipService,
  ) {}

  @Get('types')
  @UseGuards(ThrottlerGuard)
  @Throttle({
    default: {
      limit: 60,
      ttl: 60_000,
    },
  })
  @ApiOperation({
    summary: 'List available membership types',
  })
  findMembershipTypes() {
    return this.membershipService.findActiveMembershipTypes();
  }

  @Post('applications')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    default: {
      limit: 5,
      ttl: 60_000,
    },
  })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'bankDepositReceipt', maxCount: 1 },
        { name: 'idPhoto', maxCount: 1 },
      ],
      {
        storage: memoryStorage(),
        limits: {
          fileSize: MAX_RECEIPT_SIZE,
          files: 2,
          fields: 30,
          fieldSize: 64 * 1024,
        },
      },
    ),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Submit a membership application with supporting documents',
  })
  @ApiCreatedResponse({
    description: 'The application was successfully submitted.',
  })
  createApplication(
    @Body() dto: CreateMembershipApplicationDto,
    @UploadedFiles() files: MembershipUploadFiles,
    @Req() request: Request,
  ) {
    const uploads = validateMembershipUploads(files);

    return this.membershipService.createApplication(
      dto,
      uploads,
      request.ip,
      request.get('user-agent') ?? undefined,
    );
  }
}