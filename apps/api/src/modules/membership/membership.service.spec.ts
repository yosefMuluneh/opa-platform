import {
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import {
  ApplicationPaymentStatus,
  ApplicationStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ReviewAction,
} from '@prisma/client';
import {
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { StorageService } from '../media/storage.service';
import { CreateMembershipApplicationDto } from './dto/create-membership-application.dto';
import type { MembershipUpload } from './membership-upload.util';
import { MembershipService } from './membership.service';

type MockFunction = jest.Mock<(...args: any[]) => any>;

describe('MembershipService', () => {
  let service: MembershipService;

  let prisma: {
    membershipType: {
      findMany: MockFunction;
      findFirst: MockFunction;
    };
    $transaction: MockFunction;
  };

  let transaction: {
    membershipApplication: {
      create: MockFunction;
    };
    applicationReview: {
      create: MockFunction;
    };
    media: {
      create: MockFunction;
    };
    membershipPayment: {
      create: MockFunction;
    };
    applicationDocument: {
      create: MockFunction;
    };
  };

  let audit: {
    record: MockFunction;
  };

  let storage: {
    upload: MockFunction;
    delete: MockFunction;
  };

  const activeMembershipType = {
    id: 'membership-type-1',
    code: 'REGULAR',
    requiresPayment: true,
    fee: new Prisma.Decimal(500),
    currency: 'ETB',
  };

  const applicationResult = {
    id: 'application-1',
    trackingRef: 'OPA-ABC123',
    status: ApplicationStatus.SUBMITTED,
    submittedAt: new Date('2026-11-05T10:00:00.000Z'),
  };

  const receiptBuffer = Buffer.from(
    '%PDF-1.4\nTest membership receipt',
  );

  const receiptUpload: MembershipUpload = {
    file: {
      buffer: receiptBuffer,
      size: receiptBuffer.length,
      originalname: 'bank-receipt.pdf',
    },
    mimeType: 'application/pdf',
    extension: 'pdf',
  };

  const uploads = {
    bankDepositReceipt: receiptUpload,
  };

  const validDto: CreateMembershipApplicationDto = {
    membershipTypeId: 'membership-type-1',
    title: 'Doctor',
    firstName: 'Abebe',
    middleName: 'Kebede',
    lastName: 'Bekele',
    dateOfBirth: '1985-06-15',
    sex: 'Male',
    maritalStatus: 'Married',
    email: 'abebe@example.com',
    phone: '+251911234567',
    addressLine1: 'Bole, Road 1',
    city: 'Addis Ababa',
    region: 'Addis Ababa',
    postalCode: '1000',
    country: 'Ethiopia',
    annualMembershipFeeCategory: 'Regular',
    professionalLevel: 'Specialist',
    areaOfPractice: 'Specialist',
    professionalCategory: 'Clinical',
    employmentStatus: 'Governmental',
    professionalId: 'ET-12345',
    institution: 'Oromia General Hospital',
    applicantNotes: 'Application notes',
  };

  beforeEach(() => {
    jest.clearAllMocks();

    audit = {
      record: jest.fn(),
    };

    storage = {
      upload: jest.fn(async (key: string) => ({
        bucket: 'opa-test-private',
        key,
      })),
      delete: jest.fn(),
    };

    transaction = {
      membershipApplication: {
        create: jest.fn(),
      },
      applicationReview: {
        create: jest.fn(),
      },
      media: {
        create: jest.fn(),
      },
      membershipPayment: {
        create: jest.fn(),
      },
      applicationDocument: {
        create: jest.fn(),
      },
    };

    prisma = {
      membershipType: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      $transaction: jest.fn(),
    };

    service = new MembershipService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      storage as unknown as StorageService,
    );

    jest.mocked(prisma.membershipType.findMany)
      .mockResolvedValue([] as never);

    jest.mocked(prisma.membershipType.findFirst)
      .mockResolvedValue(activeMembershipType as never);

    jest.mocked(transaction.membershipApplication.create)
      .mockResolvedValue(applicationResult as never);

    jest.mocked(transaction.applicationReview.create)
      .mockResolvedValue({} as never);

    jest.mocked(transaction.media.create)
      .mockResolvedValue({ id: 'receipt-media-1' } as never);

    jest.mocked(transaction.membershipPayment.create)
      .mockResolvedValue({} as never);

    jest.mocked(transaction.applicationDocument.create)
      .mockResolvedValue({} as never);

    jest.mocked(audit.record).mockResolvedValue(undefined);

    jest.mocked(prisma.$transaction).mockImplementation(
      async (callback: unknown) => {
        if (typeof callback !== 'function') {
          throw new Error('Expected a transaction callback.');
        }

        return callback(transaction as never);
      },
    );
  });

  describe('findActiveMembershipTypes', () => {
    it('should return only active membership types', async () => {
      const types = [
        {
          id: 'type-1',
          code: 'REGULAR',
          name: 'Regular Membership',
          description: 'Regular membership',
          fee: new Prisma.Decimal(500),
          currency: 'ETB',
          requiresPayment: true,
        },
      ];

      jest.mocked(prisma.membershipType.findMany)
        .mockResolvedValue(types as never);

      const result = await service.findActiveMembershipTypes();

      expect(prisma.membershipType.findMany).toHaveBeenCalledWith({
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

      expect(result).toEqual([
        {
          ...types[0],
          fee: '500',
        },
      ]);
    });
  });

  describe('createApplication', () => {
    it('should reject an unavailable membership type', async () => {
      jest.mocked(prisma.membershipType.findFirst)
        .mockResolvedValue(null);

      await expect(
        service.createApplication(validDto, uploads),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(storage.upload).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject a paid membership type without a valid fee', async () => {
      jest.mocked(prisma.membershipType.findFirst)
        .mockResolvedValue({
          ...activeMembershipType,
          fee: null,
        } as never);

      await expect(
        service.createApplication(validDto, uploads),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(storage.upload).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should normalize applicant data and create the application', async () => {
      const dto = {
        ...validDto,
        firstName: '  Abebe  ',
        email: '  ABEBE@EXAMPLE.COM  ',
        middleName: '  ',
        institution: '  Hospital  ',
      };

      await service.createApplication(dto, uploads);

      expect(
        transaction.membershipApplication.create,
      ).toHaveBeenCalledWith({
        data: expect.objectContaining({
          title: 'Doctor',
          firstName: 'Abebe',
          middleName: null,
          lastName: 'Bekele',
          dateOfBirth: new Date('1985-06-15T00:00:00.000Z'),
          sex: 'Male',
          maritalStatus: 'Married',
          email: 'abebe@example.com',
          phone: '+251911234567',
          addressLine1: 'Bole, Road 1',
          city: 'Addis Ababa',
          region: 'Addis Ababa',
          postalCode: '1000',
          country: 'Ethiopia',
          annualMembershipFeeCategory: 'Regular',
          professionalLevel: 'Specialist',
          areaOfPractice: 'Specialist',
          professionalCategory: 'Clinical',
          employmentStatus: 'Governmental',
          institution: 'Hospital',
          status: ApplicationStatus.SUBMITTED,
          paymentStatus:
            ApplicationPaymentStatus.RECEIPT_SUBMITTED,
          trackingRef: expect.stringMatching(/^OPA-[A-F0-9]{24}$/),
        }),
        select: {
          id: true,
          trackingRef: true,
          status: true,
          submittedAt: true,
        },
      });
    });

    it('should upload the receipt to private storage', async () => {
      await service.createApplication(validDto, uploads);

      expect(storage.upload).toHaveBeenCalledWith(
        expect.stringMatching(
          /^membership-applications\/OPA-[A-F0-9]{24}\/[a-f0-9-]+\.pdf$/,
        ),
        receiptBuffer,
        'application/pdf',
      );
    });

    it('should create private media metadata for the receipt', async () => {
      await service.createApplication(validDto, uploads);

      expect(transaction.media.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          storageProvider: 's3-compatible',
          bucket: 'opa-test-private',
          originalName: 'bank-receipt.pdf',
          mimeType: 'application/pdf',
          sizeBytes: BigInt(receiptBuffer.length),
          visibility: 'PRIVATE',
        }),
        select: {
          id: true,
        },
      });
    });

    it('should create a payment with RECEIPT_SUBMITTED status for paid membership', async () => {
      await service.createApplication(validDto, uploads);

      expect(
        transaction.membershipPayment.create,
      ).toHaveBeenCalledWith({
        data: {
          applicationId: 'application-1',
          amount: activeMembershipType.fee,
          currency: 'ETB',
          method: PaymentMethod.BANK_DEPOSIT,
          status: PaymentStatus.RECEIPT_SUBMITTED,
          receiptMediaId: 'receipt-media-1',
        },
      });

      expect(
        transaction.applicationDocument.create,
      ).not.toHaveBeenCalled();
    });

    it('should create the initial application review record', async () => {
      await service.createApplication(validDto, uploads);

      expect(
        transaction.applicationReview.create,
      ).toHaveBeenCalledWith({
        data: {
          applicationId: 'application-1',
          action: ReviewAction.SUBMITTED,
          previousStatus: null,
          newStatus: ApplicationStatus.SUBMITTED,
          note: 'Application submitted through the public application form.',
        },
      });
    });

    it('should record the audit event in the same transaction', async () => {
      await service.createApplication(
        validDto,
        uploads,
        '127.0.0.1',
        'Jest Test Agent',
      );

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: null,
          action: 'MEMBERSHIP_APPLICATION_SUBMITTED',
          entityType: 'MEMBERSHIP_APPLICATION',
          entityId: 'application-1',
          metadata: expect.objectContaining({
            membershipTypeCode: 'REGULAR',
            paymentRequired: true,
            receiptSubmitted: true,
            idPhotoUploaded: false,
          }),
          ipAddress: '127.0.0.1',
          userAgent: 'Jest Test Agent',
        }),
        transaction,
      );
    });

    it('should set payment status to NOT_REQUIRED for free membership types', async () => {
      jest.mocked(prisma.membershipType.findFirst)
        .mockResolvedValue({
          ...activeMembershipType,
          requiresPayment: false,
          fee: null,
        } as never);

      await service.createApplication(validDto, uploads);

      expect(
        transaction.membershipApplication.create,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            paymentStatus: ApplicationPaymentStatus.NOT_REQUIRED,
          }),
        }),
      );

      expect(
        transaction.membershipPayment.create,
      ).not.toHaveBeenCalled();

      expect(
        transaction.applicationDocument.create,
      ).toHaveBeenCalledWith({
        data: {
          applicationId: 'application-1',
          documentType: 'BANK_DEPOSIT_RECEIPT',
          mediaId: 'receipt-media-1',
        },
      });
    });

    it('should save an optional ID photo as an application document', async () => {
      const photoBuffer = Buffer.from([
        0x89, 0x50, 0x4e, 0x47,
        0x0d, 0x0a, 0x1a, 0x0a,
      ]);

      const photoUpload: MembershipUpload = {
        file: {
          buffer: photoBuffer,
          size: photoBuffer.length,
          originalname: 'doctor-photo.png',
        },
        mimeType: 'image/png',
        extension: 'png',
      };

      jest.mocked(transaction.media.create)
        .mockResolvedValueOnce({
          id: 'receipt-media-1',
        } as never)
        .mockResolvedValueOnce({
          id: 'photo-media-1',
        } as never);

      await service.createApplication(validDto, {
        bankDepositReceipt: receiptUpload,
        idPhoto: photoUpload,
      });

      expect(storage.upload).toHaveBeenCalledTimes(2);

      expect(
        transaction.applicationDocument.create,
      ).toHaveBeenCalledWith({
        data: {
          applicationId: 'application-1',
          documentType: 'ID_PHOTO',
          mediaId: 'photo-media-1',
        },
      });
    });

    it('should remove uploaded objects if the database transaction fails', async () => {
      jest.mocked(prisma.$transaction)
        .mockRejectedValue(new Error('Database transaction failed'));

      await expect(
        service.createApplication(validDto, uploads),
      ).rejects.toThrow('Database transaction failed');

      expect(storage.upload).toHaveBeenCalledTimes(1);
      expect(storage.delete).toHaveBeenCalledWith(
        expect.stringMatching(
          /^membership-applications\/OPA-[A-F0-9]{24}\/[a-f0-9-]+\.pdf$/,
        ),
      );
    });

    it('should return only the tracking reference and submission details', async () => {
      const result = await service.createApplication(
        validDto,
        uploads,
      );

      expect(result).toEqual({
        trackingRef: applicationResult.trackingRef,
        status: applicationResult.status,
        submittedAt: applicationResult.submittedAt,
      });

      expect(result).not.toHaveProperty('email');
      expect(result).not.toHaveProperty('firstName');
    });
  });
});