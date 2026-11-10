import { BadRequestException } from '@nestjs/common';
import { Member } from '@prisma/client';

export const MAX_RECEIPT_SIZE = 10 * 1024 * 1024;
export const MAX_PHOTO_SIZE = 5 * 1024 * 1024;

export interface MembershipUploadedFile {
  buffer: Buffer;
  size: number;
  originalname: string;
}

export interface MembershipUpload {
  file: MembershipUploadedFile;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  extension: 'jpg' | 'png' | 'pdf';
}

export interface MembershipUploadFiles {
  bankDepositReceipt?: MembershipUploadedFile[];
  idPhoto?: MembershipUploadedFile[];
}

function detectFileType(
  buffer: Buffer,
): MembershipUpload['mimeType'] | null {
  // JPEG signature
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  // PNG signature
  const pngSignature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47,
    0x0d, 0x0a, 0x1a, 0x0a,
  ]);

  if (
    buffer.length >= pngSignature.length &&
    buffer.subarray(0, pngSignature.length).equals(pngSignature)
  ) {
    return 'image/png';
  }

  // PDF signature
  if (
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  ) {
    return 'application/pdf';
  }

  return null;
}

function validateFile(
  file: MembershipUploadedFile,
  label: string,
  maxSize: number,
): MembershipUpload {
  if (!file.buffer || file.buffer.length === 0) {
    throw new BadRequestException(`${label} is empty.`);
  }

  if (file.size > maxSize || file.buffer.length > maxSize) {
    throw new BadRequestException(
      `${label} exceeds the maximum allowed file size.`,
    );
  }

  const mimeType = detectFileType(file.buffer);

  if (!mimeType) {
    throw new BadRequestException(
      `${label} must be a valid JPEG, PNG, or PDF file.`,
    );
  }

  const extension = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'application/pdf': 'pdf',
  }[mimeType] as MembershipUpload['extension'];

  return {
    file,
    mimeType,
    extension,
  };
}

export function validateMembershipUploads(
  files: MembershipUploadFiles,
): {
  bankDepositReceipt: MembershipUpload;
  idPhoto?: MembershipUpload;
} {
  const receipt = files.bankDepositReceipt?.[0];

  if (!receipt) {
    throw new BadRequestException(
      'A bank deposit receipt is required.',
    );
  }

  const bankDepositReceipt = validateFile(
    receipt,
    'Bank deposit receipt',
    MAX_RECEIPT_SIZE,
  );

  const photo = files.idPhoto?.[0];

  const idPhoto = photo
    ? validateFile(photo, 'ID photo', MAX_PHOTO_SIZE)
    : undefined;

  return {
    bankDepositReceipt,
    idPhoto,
  };
}