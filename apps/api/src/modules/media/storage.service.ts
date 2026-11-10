import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  private readonly client: S3Client | null;
  private readonly bucket: string | null;

  constructor(private readonly config: ConfigService) {
    const accountId = this.config.get<string>('R2_ACCOUNT_ID');
    const accessKeyId = this.config.get<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = this.config.get<string>(
      'R2_SECRET_ACCESS_KEY',
    );
    const bucket = this.config.get<string>('R2_BUCKET_NAME');

    if (accountId && accessKeyId && secretAccessKey && bucket) {
      this.bucket = bucket;

      this.client = new S3Client({
        region: 'auto',
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        forcePathStyle: true,
        credentials: {
          accessKeyId,
          secretAccessKey,
        },
      });
    } else {
      this.bucket = null;
      this.client = null;
    }
  }

  private ensureConfigured(): {
    client: S3Client;
    bucket: string;
  } {
    if (!this.client || !this.bucket) {
      throw new ServiceUnavailableException(
        'Document storage is not configured.',
      );
    }

    return {
      client: this.client,
      bucket: this.bucket,
    };
  }

  async upload(
    key: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<{ bucket: string; key: string }> {
    const { client, bucket } = this.ensureConfigured();

    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        ContentLength: buffer.length,
        CacheControl: 'private, no-store',
      }),
    );

    return { bucket, key };
  }

  async download(
    key: string,
    expectedBucket: string,
  ): Promise<Buffer> {
    const { client, bucket } = this.ensureConfigured();

    // Only allow objects from the application's configured private bucket.
    if (expectedBucket !== bucket) {
      throw new NotFoundException('Document not found.');
    }

    try {
      const result = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
        }),
      );

      if (!result.Body) {
        throw new NotFoundException('Document not found.');
      }

      const bytes = await result.Body.transformToByteArray();

      return Buffer.from(bytes);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }

      const statusCode =
        typeof error === 'object' && error !== null
          ? (error as { $metadata?: { httpStatusCode?: number } })
              .$metadata?.httpStatusCode
          : undefined;

      const errorName =
        error instanceof Error ? error.name : undefined;

      if (statusCode === 404 || errorName === 'NoSuchKey') {
        throw new NotFoundException('Document not found.');
      }

      this.logger.error(
        'Failed to retrieve private document from storage.',
        error instanceof Error ? error.stack : undefined,
      );

      throw new ServiceUnavailableException(
        'Document storage is temporarily unavailable.',
      );
    }
  }

  async delete(key: string): Promise<void> {
    const { client, bucket } = this.ensureConfigured();

    try {
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: key,
        }),
      );
    } catch (error) {
      this.logger.error(
        `Failed to delete storage object: ${key}`,
        error instanceof Error ? error.stack : undefined,
      );

      throw error;
    }
  }
}