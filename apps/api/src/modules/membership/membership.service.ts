import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  ApplicationPaymentStatus,
  ApplicationStatus,
  MediaVisibility,
  PaymentMethod,
  PaymentStatus,
  ReviewAction,
} from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../media/storage.service';
import { CreateMembershipApplicationDto } from './dto/create-membership-application.dto';
import type { MembershipUpload } from './membership-upload.util';

@Injectable()
export class MembershipService {
  private readonly logger = new Logger(MembershipService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async findActiveMembershipTypes() {
    const membershipTypes = await this.prisma.membershipType.findMany({
      where: {
        isActive: true,
      },
      orderBy: {
        name: 'asc',
      },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        fee: true,
        currency: true,
        requiresPayment: true,
      },
    });

    return membershipTypes.map((type) => ({
      ...type,
      fee: type.fee?.toString() ?? null,
    }));
  }

  async createApplication(
    dto: CreateMembershipApplicationDto,
    uploads: {
      bankDepositReceipt: MembershipUpload;
      idPhoto?: MembershipUpload;
    },
    ipAddress?: string,
    userAgent?: string,
  ) {
    const membershipType =
      await this.prisma.membershipType.findFirst({
        where: {
          id: dto.membershipTypeId,
          isActive: true,
        },
        select: {
          id: true,
          code: true,
          requiresPayment: true,
          fee: true,
          currency: true,
        },
      });

    if (!membershipType) {
      throw new NotFoundException(
        'The selected membership type is not available.',
      );
    }

    // A paid membership type must have a valid fee configured.
    if (
      membershipType.requiresPayment &&
      (!membershipType.fee ||
        membershipType.fee.lessThanOrEqualTo(0))
    ) {
      throw new ConflictException(
        'The selected membership type is not configured correctly. Please contact the association.',
      );
    }

    const trackingRef = this.generateTrackingReference();

    const paymentStatus = membershipType.requiresPayment
      ? ApplicationPaymentStatus.RECEIPT_SUBMITTED
      : ApplicationPaymentStatus.NOT_REQUIRED;

    const uploadedObjects: Array<{
      key: string;
      bucket: string;
    }> = [];

    try {
      // Upload the required receipt to private object storage.
      const receiptKey = this.generateStorageKey(
        trackingRef,
        uploads.bankDepositReceipt.extension,
      );

      const receiptObject = await this.storage.upload(
        receiptKey,
        uploads.bankDepositReceipt.file.buffer,
        uploads.bankDepositReceipt.mimeType,
      );

      uploadedObjects.push(receiptObject);

      // Upload the optional ID photo, if provided.
      let photoObject: { bucket: string; key: string } | undefined;

      if (uploads.idPhoto) {
        const photoKey = this.generateStorageKey(
          trackingRef,
          uploads.idPhoto.extension,
        );

        photoObject = await this.storage.upload(
          photoKey,
          uploads.idPhoto.file.buffer,
          uploads.idPhoto.mimeType,
        );

        uploadedObjects.push(photoObject);
      }

      const result = await this.prisma.$transaction(
        async (transaction) => {
          const application =
            await transaction.membershipApplication.create({
              data: {
                trackingRef,
                membershipTypeId: membershipType.id,

                // Personal information
                title: dto.title,
                firstName: dto.firstName.trim(),
                middleName: this.normalizeOptional(dto.middleName),
                lastName: dto.lastName.trim(),
                dateOfBirth: dto.dateOfBirth
                  ? new Date(dto.dateOfBirth)
                  : null,
                sex: dto.sex,
                maritalStatus: dto.maritalStatus.trim(),
                phone: dto.phone.trim(),
                email: dto.email.trim().toLowerCase(),

                // Address (optional in the original form)
                addressLine1: this.normalizeOptional(dto.addressLine1),
                city: this.normalizeOptional(dto.city),
                region: this.normalizeOptional(dto.region),
                postalCode: this.normalizeOptional(dto.postalCode),
                country: this.normalizeOptional(dto.country),

                // Membership and professional information
                annualMembershipFeeCategory:
                  this.normalizeOptional(
                    dto.annualMembershipFeeCategory,
                  ),
                professionalLevel: this.normalizeOptional(
                  dto.professionalLevel,
                ),
                areaOfPractice: dto.areaOfPractice,
                specialty: this.normalizeOptional(dto.specialty),
                professionalCategory:
                  dto.professionalCategory.trim(),
                employmentStatus: dto.employmentStatus,

                // Existing optional fields
                professionalId: this.normalizeOptional(
                  dto.professionalId,
                ),
                institution: this.normalizeOptional(dto.institution),
                applicantNotes: this.normalizeOptional(
                  dto.applicantNotes,
                ),

                status: ApplicationStatus.SUBMITTED,
                paymentStatus,
              },
              select: {
                id: true,
                trackingRef: true,
                status: true,
                submittedAt: true,
              },
            });

          // Save the receipt's private media metadata.
          const receiptMedia =
            await transaction.media.create({
              data: {
                storageProvider: 's3-compatible',
                bucket: receiptObject.bucket,
                storageKey: receiptObject.key,
                originalName: this.sanitizeOriginalName(
                  uploads.bankDepositReceipt.file.originalname,
                  uploads.bankDepositReceipt.extension,
                ),
                mimeType: uploads.bankDepositReceipt.mimeType,
                sizeBytes: BigInt(
                  uploads.bankDepositReceipt.file.size,
                ),
                visibility: MediaVisibility.PRIVATE,
              },
              select: {
                id: true,
              },
            });

          if (membershipType.requiresPayment) {
            // Receipt submission is not payment verification.
            await transaction.membershipPayment.create({
              data: {
                applicationId: application.id,
                amount: membershipType.fee!,
                currency: membershipType.currency,
                method: PaymentMethod.BANK_DEPOSIT,
                status: PaymentStatus.RECEIPT_SUBMITTED,
                receiptMediaId: receiptMedia.id,
              },
            });
          } else {
            // Free applications still retain the required receipt.
            await transaction.applicationDocument.create({
              data: {
                applicationId: application.id,
                documentType: 'BANK_DEPOSIT_RECEIPT',
                mediaId: receiptMedia.id,
              },
            });
          }

          // Save the optional ID photo.
          if (uploads.idPhoto && photoObject) {
            const photoMedia =
              await transaction.media.create({
                data: {
                  storageProvider: 's3-compatible',
                  bucket: photoObject.bucket,
                  storageKey: photoObject.key,
                  originalName: this.sanitizeOriginalName(
                    uploads.idPhoto.file.originalname,
                    uploads.idPhoto.extension,
                  ),
                  mimeType: uploads.idPhoto.mimeType,
                  sizeBytes: BigInt(uploads.idPhoto.file.size),
                  visibility: MediaVisibility.PRIVATE,
                },
                select: {
                  id: true,
                },
              });

            await transaction.applicationDocument.create({
              data: {
                applicationId: application.id,
                documentType: 'ID_PHOTO',
                mediaId: photoMedia.id,
              },
            });
          }

          await transaction.applicationReview.create({
            data: {
              applicationId: application.id,
              action: ReviewAction.SUBMITTED,
              previousStatus: null,
              newStatus: ApplicationStatus.SUBMITTED,
              note: 'Application submitted through the public application form.',
            },
          });

          await this.audit.record(
            {
              actorId: null,
              action: 'MEMBERSHIP_APPLICATION_SUBMITTED',
              entityType: 'MEMBERSHIP_APPLICATION',
              entityId: application.id,
              metadata: {
                trackingRef: application.trackingRef,
                membershipTypeCode: membershipType.code,
                paymentRequired: membershipType.requiresPayment,
                receiptSubmitted: true,
                idPhotoUploaded: Boolean(uploads.idPhoto),
              },
              ipAddress,
              userAgent,
            },
            transaction,
          );

          // Do not return personal application information publicly.
          return {
            trackingRef: application.trackingRef,
            status: application.status,
            submittedAt: application.submittedAt,
          };
        },
      );

      return result;
    } catch (error) {
      // Remove uploaded objects if the database operation fails.
      for (const object of uploadedObjects) {
        try {
          await this.storage.delete(object.key);
        } catch (cleanupError) {
          this.logger.error(
            `Failed to clean up an uploaded membership document.`,
            cleanupError instanceof Error
              ? cleanupError.stack
              : undefined,
          );
        }
      }

      throw error;
    }
  }

  private generateTrackingReference(): string {
    return `OPA-${randomBytes(12).toString('hex').toUpperCase()}`;
  }

  private generateStorageKey(
    trackingRef: string,
    extension: string,
  ): string {
    return `membership-applications/${trackingRef}/${randomUUID()}.${extension}`;
  }

  private sanitizeOriginalName(
    originalName: string,
    extension: string,
  ): string {
    const basename =
      originalName.split(/[\\/]/).pop() || 'document';

    const stem = basename
      .replace(/\.[^.]*$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 120);

    return `${stem || 'document'}.${extension}`;
  }

  private normalizeOptional(
    value: string | undefined,
  ): string | null {
    const normalized = value?.trim();

    return normalized ? normalized : null;
  }
}