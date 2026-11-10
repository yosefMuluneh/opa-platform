
import { createHash, randomBytes } from 'node:crypto';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ApplicationPaymentStatus,
  ApplicationStatus,
  PaymentMethod,
  PaymentStatus,
  UserStatus,
} from '@prisma/client';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from '@jest/globals';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageService } from '../src/modules/media/storage.service';

const API_PREFIX = '/api/v1';
const ADMIN_ORIGIN = 'http://localhost:3001';

const PAID_TYPE_ID = 'e2e-membership-paid';
const FREE_TYPE_ID = 'e2e-membership-free';
const INACTIVE_TYPE_ID = 'e2e-membership-inactive';

const PAID_TYPE_CODE = 'E2E_PAID';
const FREE_TYPE_CODE = 'E2E_FREE';
const INACTIVE_TYPE_CODE = 'E2E_INACTIVE';

const PAID_EMAIL = 'membership-paid-e2e@opa.test';
const FREE_EMAIL = 'membership-free-e2e@opa.test';

const DOWNLOAD_ADMIN_EMAIL = 'membership-download-admin-e2e@opa.test';
const DOWNLOAD_LIMITED_EMAIL = 'membership-download-limited-e2e@opa.test';

const DOWNLOAD_ADMIN_ROLE = 'E2E_MEMBERSHIP_DOWNLOAD_ADMIN';
const DOWNLOAD_LIMITED_ROLE = 'E2E_MEMBERSHIP_DOWNLOAD_LIMITED';

const MEMBERSHIP_READ_PERMISSION = 'membership.applications.read';

const USER_AGENT = 'OPA Membership E2E Test';

const TEST_RECEIPT = Buffer.from(
  '%PDF-1.4\nTest membership receipt',
);

describe('Membership Applications E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      throw new Error(
        'DATABASE_URL is required. Point it to the isolated opa_test database.',
      );
    }

    const databaseName = new URL(databaseUrl).pathname
      .replace(/^\//, '')
      .split('?')[0];

    if (databaseName !== 'opa_test') {
      throw new Error(
        `E2E tests must use the opa_test database. Current database: ${databaseName}`,
      );
    }

    process.env.NODE_ENV = 'test';
    process.env.WEB_ORIGIN = 'http://localhost:3000';
    process.env.ADMIN_ORIGIN = ADMIN_ORIGIN;
    process.env.API_ORIGIN = 'http://localhost:4000';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideGuard(ThrottlerGuard)
      .useValue({
        canActivate: () => true,
      })
      .overrideProvider(StorageService)
      .useValue({
        upload: async (key: string) => ({
          bucket: 'opa-test-private',
          key,
        }),
        download: async () => TEST_RECEIPT,
        delete: async () => undefined,
      })
      .compile();

    app = moduleRef.createNestApplication();

    configureApp(app);

    await app.init();

    prisma = app.get(PrismaService);

    await cleanFixtures();

    await prisma.membershipType.createMany({
      data: [
        {
          id: PAID_TYPE_ID,
          code: PAID_TYPE_CODE,
          name: 'E2E Paid Membership',
          description: 'Paid membership type for E2E tests',
          fee: '500',
          currency: 'ETB',
          requiresPayment: true,
          isActive: true,
        },
        {
          id: FREE_TYPE_ID,
          code: FREE_TYPE_CODE,
          name: 'E2E Free Membership',
          description: 'Free membership type for E2E tests',
          fee: null,
          currency: 'ETB',
          requiresPayment: false,
          isActive: true,
        },
        {
          id: INACTIVE_TYPE_ID,
          code: INACTIVE_TYPE_CODE,
          name: 'E2E Inactive Membership',
          description: 'Inactive membership type for E2E tests',
          fee: '500',
          currency: 'ETB',
          requiresPayment: true,
          isActive: false,
        },
      ],
    });
  });

  afterAll(async () => {
    if (prisma) {
      await cleanFixtures();
    }

    if (app) {
      await app.close();
    }
  });

  async function cleanFixtures(): Promise<void> {
    const applications = await prisma.membershipApplication.findMany({
      where: {
        email: {
          in: [PAID_EMAIL, FREE_EMAIL],
        },
      },
      select: {
        id: true,
      },
    });

    const applicationIds = applications.map(
      (application) => application.id,
    );

    if (applicationIds.length > 0) {
      // Collect media references before deleting their related records.
      const documents = await prisma.applicationDocument.findMany({
        where: {
          applicationId: {
            in: applicationIds,
          },
        },
        select: {
          mediaId: true,
        },
      });

      const payments = await prisma.membershipPayment.findMany({
        where: {
          applicationId: {
            in: applicationIds,
          },
        },
        select: {
          receiptMediaId: true,
        },
      });

      const mediaIds = [
        ...documents.map((document) => document.mediaId),
        ...payments
          .map((payment) => payment.receiptMediaId)
          .filter((id): id is string => id !== null),
      ];

      await prisma.auditLog.deleteMany({
        where: {
          entityType: 'MEMBERSHIP_APPLICATION',
          entityId: {
            in: applicationIds,
          },
        },
      });

      await prisma.applicationReview.deleteMany({
        where: {
          applicationId: {
            in: applicationIds,
          },
        },
      });

      await prisma.applicationDocument.deleteMany({
        where: {
          applicationId: {
            in: applicationIds,
          },
        },
      });

      await prisma.membershipPayment.deleteMany({
        where: {
          applicationId: {
            in: applicationIds,
          },
        },
      });

      if (mediaIds.length > 0) {
        await prisma.media.deleteMany({
          where: {
            id: {
              in: mediaIds,
            },
          },
        });
      }

      await prisma.membershipApplication.deleteMany({
        where: {
          id: {
            in: applicationIds,
          },
        },
      });
    }

        await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            DOWNLOAD_ADMIN_EMAIL,
            DOWNLOAD_LIMITED_EMAIL,
          ],
        },
      },
    });

    await prisma.role.deleteMany({
      where: {
        name: {
          in: [
            DOWNLOAD_ADMIN_ROLE,
            DOWNLOAD_LIMITED_ROLE,
          ],
        },
      },
    });

    await prisma.membershipType.deleteMany({
      where: {
        id: {
          in: [
            PAID_TYPE_ID,
            FREE_TYPE_ID,
            INACTIVE_TYPE_ID,
          ],
        },
      },
    });
  }

    async function createAuthenticatedUser(
    email: string,
    roleName: string,
    hasMembershipReadPermission: boolean,
  ): Promise<string> {
    const user = await prisma.user.create({
      data: {
        name: 'Membership Download E2E User',
        email,
        status: UserStatus.ACTIVE,
      },
    });

    const role = await prisma.role.upsert({
      where: { name: roleName },
      update: {},
      create: {
        name: roleName,
        description: 'Role for membership document download E2E tests',
        isSystem: false,
      },
    });

    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: role.id,
      },
    });

    if (hasMembershipReadPermission) {
      const permission = await prisma.permission.upsert({
        where: { key: MEMBERSHIP_READ_PERMISSION },
        update: {},
        create: {
          key: MEMBERSHIP_READ_PERMISSION,
          description: 'View membership applications',
        },
      });

      await prisma.rolePermission.create({
        data: {
          roleId: role.id,
          permissionId: permission.id,
        },
      });
    }

    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256')
      .update(token)
      .digest('hex');

    await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        userAgent: USER_AGENT,
      },
    });

    return token;
  }

  function validApplication(
    overrides: Record<string, unknown> = {},
  ) {
    return {
      membershipTypeId: PAID_TYPE_ID,
      title: 'Doctor',
      firstName: 'Abebe',
      middleName: 'Kebede',
      lastName: 'Bekele',
      dateOfBirth: '1985-06-15',
      sex: 'Male',
      maritalStatus: 'Married',
      email: PAID_EMAIL,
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
      professionalId: 'ET-E2E-12345',
      institution: 'E2E General Hospital',
      applicantNotes: 'Membership E2E test application',
      ...overrides,
    };
  }

  function submitApplication(
    body: Record<string, unknown>,
  ) {
    const req = request(app.getHttpServer())
      .post(`${API_PREFIX}/membership/applications`)
      .set('Origin', ADMIN_ORIGIN)
      .set('User-Agent', USER_AGENT);

    for (const [key, value] of Object.entries(body)) {
      if (value !== undefined && value !== null) {
        req.field(key, String(value));
      }
    }

    return req.attach(
      'bankDepositReceipt',
      TEST_RECEIPT,
      {
        filename: 'bank-receipt.pdf',
        contentType: 'application/pdf',
      },
    );
  }

  it('returns active membership types and excludes inactive types', async () => {
    const response = await request(app.getHttpServer())
      .get(`${API_PREFIX}/membership/types`);

    expect(response.status).toBe(200);

    expect(response.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: PAID_TYPE_ID,
          code: PAID_TYPE_CODE,
          name: 'E2E Paid Membership',
          fee: '500',
          currency: 'ETB',
          requiresPayment: true,
        }),
        expect.objectContaining({
          id: FREE_TYPE_ID,
          code: FREE_TYPE_CODE,
          name: 'E2E Free Membership',
          fee: null,
          currency: 'ETB',
          requiresPayment: false,
        }),
      ]),
    );

    expect(
      response.body.some(
        (type: { id: string }) => type.id === INACTIVE_TYPE_ID,
      ),
    ).toBe(false);
  });

  it('submits a paid application and records its review, payment, receipt, and audit event', async () => {
    const response = await submitApplication(
      validApplication(),
    );

    expect(response.status).toBe(201);

    expect(response.body).toMatchObject({
      status: ApplicationStatus.SUBMITTED,
    });

    expect(response.body.trackingRef).toMatch(
      /^OPA-[A-F0-9]{24}$/,
    );

    expect(response.body.submittedAt).toBeTruthy();

    // The public response must not expose applicant information.
    expect(response.body).not.toHaveProperty('email');
    expect(response.body).not.toHaveProperty('firstName');
    expect(response.body).not.toHaveProperty('phone');

    const application =
      await prisma.membershipApplication.findUnique({
        where: {
          trackingRef: response.body.trackingRef,
        },
      });

    expect(application).not.toBeNull();

    expect(application).toMatchObject({
      membershipTypeId: PAID_TYPE_ID,
      firstName: 'Abebe',
      middleName: 'Kebede',
      lastName: 'Bekele',
      email: PAID_EMAIL,
      phone: '+251911234567',
      professionalId: 'ET-E2E-12345',
      institution: 'E2E General Hospital',
      status: ApplicationStatus.SUBMITTED,
      paymentStatus: ApplicationPaymentStatus.RECEIPT_SUBMITTED,

      title: 'Doctor',
      dateOfBirth: new Date('1985-06-15T00:00:00.000Z'),
      sex: 'Male',
      maritalStatus: 'Married',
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
    });

    // Confirm the receipt is linked to a pending manual-verification payment.
    const payment = await prisma.membershipPayment.findFirst({
      where: {
        applicationId: application!.id,
      },
    });

    expect(payment).not.toBeNull();
    expect(payment!.amount.toString()).toBe('500');

    expect(payment).toMatchObject({
      applicationId: application!.id,
      currency: 'ETB',
      method: PaymentMethod.BANK_DEPOSIT,
      status: PaymentStatus.RECEIPT_SUBMITTED,
    });

    expect(payment!.receiptMediaId).toBeTruthy();

    const receiptMedia = await prisma.media.findUnique({
      where: {
        id: payment!.receiptMediaId!,
      },
    });

    expect(receiptMedia).toMatchObject({
      storageProvider: 's3-compatible',
      bucket: 'opa-test-private',
      originalName: 'bank-receipt.pdf',
      mimeType: 'application/pdf',
      visibility: 'PRIVATE',
    });

    const review = await prisma.applicationReview.findFirst({
      where: {
        applicationId: application!.id,
      },
    });

    expect(review).toMatchObject({
      action: 'SUBMITTED',
      previousStatus: null,
      newStatus: ApplicationStatus.SUBMITTED,
    });

    const audit = await prisma.auditLog.findFirst({
      where: {
        entityId: application!.id,
        entityType: 'MEMBERSHIP_APPLICATION',
        action: 'MEMBERSHIP_APPLICATION_SUBMITTED',
      },
    });

    expect(audit).not.toBeNull();
    expect(audit?.actorId).toBeNull();

    expect(audit?.metadata).toMatchObject({
      trackingRef: response.body.trackingRef,
      membershipTypeCode: PAID_TYPE_CODE,
      paymentRequired: true,
      receiptSubmitted: true,
      idPhotoUploaded: false,
    });

    expect(audit?.userAgent).toBe(USER_AGENT);
  });

  it('submits a free application with NOT_REQUIRED payment status and stores its receipt', async () => {
    const response = await submitApplication(
      validApplication({
        membershipTypeId: FREE_TYPE_ID,
        email: FREE_EMAIL,
      }),
    );

    expect(response.status).toBe(201);

    expect(response.body.status).toBe(
      ApplicationStatus.SUBMITTED,
    );

    const application =
      await prisma.membershipApplication.findUnique({
        where: {
          trackingRef: response.body.trackingRef,
        },
      });

    expect(application).not.toBeNull();

    expect(application).toMatchObject({
      membershipTypeId: FREE_TYPE_ID,
      email: FREE_EMAIL,
      status: ApplicationStatus.SUBMITTED,
      paymentStatus: ApplicationPaymentStatus.NOT_REQUIRED,
    });

    // A free membership must not create a payment record.
    const paymentCount = await prisma.membershipPayment.count({
      where: {
        applicationId: application!.id,
      },
    });

    expect(paymentCount).toBe(0);

    // The original form still requires a receipt upload.
    const receiptDocument =
      await prisma.applicationDocument.findFirst({
        where: {
          applicationId: application!.id,
          documentType: 'BANK_DEPOSIT_RECEIPT',
        },
      });

    expect(receiptDocument).not.toBeNull();

    const receiptMedia = await prisma.media.findUnique({
      where: {
        id: receiptDocument!.mediaId,
      },
    });

    expect(receiptMedia).toMatchObject({
      storageProvider: 's3-compatible',
      bucket: 'opa-test-private',
      originalName: 'bank-receipt.pdf',
      mimeType: 'application/pdf',
      visibility: 'PRIVATE',
    });

    const audit = await prisma.auditLog.findFirst({
      where: {
        entityId: application!.id,
        entityType: 'MEMBERSHIP_APPLICATION',
        action: 'MEMBERSHIP_APPLICATION_SUBMITTED',
      },
    });

    expect(audit?.metadata).toMatchObject({
      membershipTypeCode: FREE_TYPE_CODE,
      paymentRequired: false,
      receiptSubmitted: true,
    });
  });

  it('rejects an application for an unavailable membership type', async () => {
    const response = await submitApplication(
      validApplication({
        membershipTypeId: 'nonexistent-membership-type',
      }),
    );

    expect(response.status).toBe(404);

    expect(response.body.message).toBe(
      'The selected membership type is not available.',
    );

    const applicationCount =
      await prisma.membershipApplication.count({
        where: {
          email: PAID_EMAIL,
        },
      });

    // One paid application was created by the earlier test.
    expect(applicationCount).toBe(1);
  });

  it('rejects invalid applicant data without creating an application', async () => {
    const response = await submitApplication(
      validApplication({
        email: 'not-an-email',
      }),
    );

    expect(response.status).toBe(400);

    const invalidApplication =
      await prisma.membershipApplication.findFirst({
        where: {
          email: 'not-an-email',
        },
      });

    expect(invalidApplication).toBeNull();
  });

  it('rejects a Regular annual fee category without a professional level', async () => {
    const response = await submitApplication(
      validApplication({
        professionalLevel: undefined,
      }),
    );

    expect(response.status).toBe(400);
  });

  it('rejects Sub-specialist practice without a specialty', async () => {
    const response = await submitApplication(
      validApplication({
        areaOfPractice: 'Sub-specialist',
        specialty: undefined,
      }),
    );

    expect(response.status).toBe(400);
  });

    it('allows an authorized user to download an application receipt', async () => {
    const application = await prisma.membershipApplication.findFirst({
      where: {
        email: PAID_EMAIL,
      },
    });

    expect(application).not.toBeNull();

    const payment = await prisma.membershipPayment.findFirst({
      where: {
        applicationId: application!.id,
      },
    });

    expect(payment?.receiptMediaId).toBeTruthy();

    const token = await createAuthenticatedUser(
      DOWNLOAD_ADMIN_EMAIL,
      DOWNLOAD_ADMIN_ROLE,
      true,
    );

    const response = await request(app.getHttpServer())
      .get(
        `${API_PREFIX}/membership/applications/${application!.id}/documents/${payment!.receiptMediaId}`,
      )
      .set('Cookie', `opa_session=${token}`)
      .set('User-Agent', USER_AGENT);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain(
      'application/pdf',
    );
    expect(response.headers['content-disposition']).toContain(
      'attachment;',
    );
    expect(response.headers['cache-control']).toBe(
      'private, no-store',
    );
    expect(response.headers['x-content-type-options']).toBe(
      'nosniff',
    );
  });

  it('denies document downloads to authenticated users without the read permission', async () => {
    const application = await prisma.membershipApplication.findFirst({
      where: {
        email: PAID_EMAIL,
      },
    });

    expect(application).not.toBeNull();

    const payment = await prisma.membershipPayment.findFirst({
      where: {
        applicationId: application!.id,
      },
    });

    expect(payment?.receiptMediaId).toBeTruthy();

    const token = await createAuthenticatedUser(
      DOWNLOAD_LIMITED_EMAIL,
      DOWNLOAD_LIMITED_ROLE,
      false,
    );

    const response = await request(app.getHttpServer())
      .get(
        `${API_PREFIX}/membership/applications/${application!.id}/documents/${payment!.receiptMediaId}`,
      )
      .set('Cookie', `opa_session=${token}`)
      .set('User-Agent', USER_AGENT);

    expect(response.status).toBe(403);
  });

  it('requires authentication to download an application document', async () => {
    const application = await prisma.membershipApplication.findFirst({
      where: {
        email: PAID_EMAIL,
      },
    });

    expect(application).not.toBeNull();

    const payment = await prisma.membershipPayment.findFirst({
      where: {
        applicationId: application!.id,
      },
    });

    expect(payment?.receiptMediaId).toBeTruthy();

    const response = await request(app.getHttpServer())
      .get(
        `${API_PREFIX}/membership/applications/${application!.id}/documents/${payment!.receiptMediaId}`,
      )
      .set('User-Agent', USER_AGENT);

    expect(response.status).toBe(401);
  });
});
