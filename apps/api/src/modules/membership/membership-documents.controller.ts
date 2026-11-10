
import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { MediaVisibility } from '@prisma/client';
import type { Response } from 'express';

import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../media/storage.service';

@Controller('membership/applications')
export class MembershipDocumentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  @Get(':applicationId/documents/:mediaId')
  @RequirePermissions('membership.applications.read')
  async downloadApplicationDocument(
    @Param('applicationId') applicationId: string,
    @Param('mediaId') mediaId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const media = await this.prisma.media.findFirst({
      where: {
        id: mediaId,
        visibility: MediaVisibility.PRIVATE,
        OR: [
          {
            applicationDocument: {
              is: { applicationId },
            },
          },
          {
            paymentReceipt: {
              is: { applicationId },
            },
          },
        ],
      },
    });

    if (!media || media.storageProvider !== 's3-compatible') {
      throw new NotFoundException('Document not found.');
    }

    const file = await this.storage.download(
      media.storageKey,
      media.bucket,
    );

    const originalName = media.originalName || 'document';

    // Use a safe ASCII fallback and preserve the original UTF-8 filename.
    const fallbackName = originalName
      .replace(/[\r\n"]/g, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 150) || 'document';

    const encodedName = encodeURIComponent(originalName)
      .replace(/['()*]/g, (character) =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
      );

    response.setHeader('Content-Type', media.mimeType);
    response.setHeader('Content-Length', file.length.toString());
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
    );
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');

    return new StreamableFile(file);
  }
}
