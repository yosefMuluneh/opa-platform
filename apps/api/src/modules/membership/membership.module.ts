
import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { AuditModule } from '../audit/audit.module';
import { MediaModule } from '../media/media.module';
import { MembershipController } from './membership.controller';
import { MembershipDocumentsController } from './membership-documents.controller';
import { MembershipService } from './membership.service';

@Module({
  imports: [
    AuditModule,
    MediaModule,
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 100,
      },
    ]),
  ],
  controllers: [
    MembershipController,
    MembershipDocumentsController,
  ],
  providers: [MembershipService],
  exports: [MembershipService],
})
export class MembershipModule {}
