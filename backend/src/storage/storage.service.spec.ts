import { join } from 'path';
import { UPLOADS_DIR, UPLOADS_URL_PREFIX } from '../common/uploads.constants';

// The service picks its backend (local disk vs. Cloudflare R2 / S3) purely
// from process.env, read once in the constructor — so each describe block
// below sets the relevant R2_* vars before constructing its own instance.
// crypto.randomUUID is mocked for deterministic generated object keys.
jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn(() => 'fixed-uuid'),
}));

const sendMock = jest.fn();
const s3ClientCtor = jest.fn();
const putObjectCommandCtor = jest.fn();
const deleteObjectCommandCtor = jest.fn();
const getObjectCommandCtor = jest.fn();
const headBucketCommandCtor = jest.fn();

// The real SDK exports classes (used with `new`), so the mocks below must be
// classes too — plain arrow/factory functions can't be invoked with `new`.
jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    send = sendMock;
    constructor(...args: unknown[]) {
      s3ClientCtor(...args);
    }
  },
  PutObjectCommand: class {
    constructor(public input: unknown) {
      putObjectCommandCtor(input);
    }
  },
  DeleteObjectCommand: class {
    constructor(public input: unknown) {
      deleteObjectCommandCtor(input);
    }
  },
  GetObjectCommand: class {
    constructor(public input: unknown) {
      getObjectCommandCtor(input);
    }
  },
  HeadBucketCommand: class {
    constructor(public input: unknown) {
      headBucketCommandCtor(input);
    }
  },
}));

const mkdirMock = jest.fn();
const statMock = jest.fn();
const unlinkMock = jest.fn();
const writeFileMock = jest.fn();

jest.mock('fs/promises', () => ({
  mkdir: (...args: unknown[]) => mkdirMock(...args),
  stat: (...args: unknown[]) => statMock(...args),
  unlink: (...args: unknown[]) => unlinkMock(...args),
  writeFile: (...args: unknown[]) => writeFileMock(...args),
}));

const existsSyncMock = jest.fn();
const createReadStreamMock = jest.fn();

jest.mock('fs', () => ({
  existsSync: (...args: unknown[]) => existsSyncMock(...args),
  createReadStream: (...args: unknown[]) => createReadStreamMock(...args),
}));

// Imported after the mocks above so the service picks up the mocked deps.
import { StorageService } from './storage.service';

const ORIGINAL_ENV = process.env;

function setR2Env() {
  process.env = {
    ...ORIGINAL_ENV,
    R2_ACCESS_KEY_ID: 'access-key',
    R2_SECRET_ACCESS_KEY: 'secret-key',
    R2_ENDPOINT: 'https://r2.example.com',
    R2_BUCKET_NAME: 'my-bucket',
  };
}

function clearR2Env() {
  process.env = { ...ORIGINAL_ENV };
  delete process.env.R2_ACCESS_KEY_ID;
  delete process.env.R2_SECRET_ACCESS_KEY;
  delete process.env.R2_ENDPOINT;
  delete process.env.R2_BUCKET_NAME;
}

afterAll(() => {
  process.env = ORIGINAL_ENV;
});

describe('StorageService — local disk backend (no R2_* config)', () => {
  let service: StorageService;

  beforeEach(() => {
    jest.clearAllMocks();
    clearR2Env();
    service = new StorageService();
  });

  it('is not R2-enabled when no R2_* env vars are set', () => {
    expect(service.isR2Enabled).toBe(false);
  });

  it('is not R2-enabled when only some R2_* env vars are set', () => {
    process.env.R2_ACCESS_KEY_ID = 'partial';
    const partiallyConfigured = new StorageService();
    expect(partiallyConfigured.isR2Enabled).toBe(false);
  });

  it('onModuleInit is a no-op (no warm-up request) for local disk', async () => {
    await service.onModuleInit();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('save writes the buffer to disk without a subdir and returns its URL', async () => {
    writeFileMock.mockResolvedValue(undefined);
    mkdirMock.mockResolvedValue(undefined);

    const url = await service.save(
      Buffer.from('hello'),
      'image/png',
      'photo.png',
    );

    const expectedKey = 'fixed-uuid.png';
    expect(mkdirMock).toHaveBeenCalledWith(UPLOADS_DIR, { recursive: true });
    expect(writeFileMock).toHaveBeenCalledWith(
      join(UPLOADS_DIR, expectedKey),
      Buffer.from('hello'),
    );
    expect(url).toBe(`${UPLOADS_URL_PREFIX}/${expectedKey}`);
  });

  it('save writes the buffer under the given subdir', async () => {
    writeFileMock.mockResolvedValue(undefined);
    mkdirMock.mockResolvedValue(undefined);

    const url = await service.save(
      Buffer.from('hello'),
      'application/pdf',
      'doc.pdf',
      'avatars',
    );

    const expectedKey = 'avatars/fixed-uuid.pdf';
    expect(writeFileMock).toHaveBeenCalledWith(
      join(UPLOADS_DIR, expectedKey),
      Buffer.from('hello'),
    );
    expect(url).toBe(`${UPLOADS_URL_PREFIX}/${expectedKey}`);
  });

  it('remove deletes the local file for a stored URL', async () => {
    unlinkMock.mockResolvedValue(undefined);

    await service.remove(`${UPLOADS_URL_PREFIX}/fixed-uuid.png`);

    expect(unlinkMock).toHaveBeenCalledWith(join(UPLOADS_DIR, 'fixed-uuid.png'));
  });

  it('remove swallows errors (best-effort cleanup)', async () => {
    unlinkMock.mockRejectedValue(new Error('ENOENT'));

    await expect(
      service.remove(`${UPLOADS_URL_PREFIX}/missing.png`),
    ).resolves.toBeUndefined();
  });

  it('getObject returns null when the local file does not exist', async () => {
    existsSyncMock.mockReturnValue(false);

    const result = await service.getObject('missing.png');

    expect(result).toBeNull();
    expect(statMock).not.toHaveBeenCalled();
  });

  it('getObject returns the stream and metadata when the local file exists', async () => {
    existsSyncMock.mockReturnValue(true);
    statMock.mockResolvedValue({ size: 1234, mtime: new Date('2026-01-01'), mtimeMs: 999 });
    const fakeStream = {} as never;
    createReadStreamMock.mockReturnValue(fakeStream);

    const result = await service.getObject('fixed-uuid.png');

    expect(createReadStreamMock).toHaveBeenCalledWith(
      join(UPLOADS_DIR, 'fixed-uuid.png'),
    );
    expect(result).toEqual({
      stream: fakeStream,
      contentLength: 1234,
      lastModified: new Date('2026-01-01'),
      etag: '1234-999',
    });
  });
});

describe('StorageService — R2 / S3-compatible backend', () => {
  let service: StorageService;

  beforeEach(() => {
    jest.clearAllMocks();
    setR2Env();
    service = new StorageService();
  });

  afterEach(() => {
    clearR2Env();
  });

  it('is R2-enabled and constructs the S3 client when all R2_* vars are set', () => {
    expect(service.isR2Enabled).toBe(true);
    expect(s3ClientCtor).toHaveBeenCalledWith(
      expect.objectContaining({
        region: 'auto',
        endpoint: 'https://r2.example.com',
        credentials: {
          accessKeyId: 'access-key',
          secretAccessKey: 'secret-key',
        },
      }),
    );
  });

  it('onModuleInit warms up the connection with a HeadBucketCommand', async () => {
    sendMock.mockResolvedValue({});

    await service.onModuleInit();

    expect(headBucketCommandCtor).toHaveBeenCalledWith({ Bucket: 'my-bucket' });
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it('onModuleInit does not throw when the warm-up request fails', async () => {
    sendMock.mockRejectedValue(new Error('network down'));

    await expect(service.onModuleInit()).resolves.toBeUndefined();
  });

  it('save uploads the buffer via PutObjectCommand and returns its URL', async () => {
    sendMock.mockResolvedValue({});

    const url = await service.save(
      Buffer.from('hello'),
      'image/png',
      'photo.png',
      'avatars',
    );

    const expectedKey = 'avatars/fixed-uuid.png';
    expect(putObjectCommandCtor).toHaveBeenCalledWith({
      Bucket: 'my-bucket',
      Key: expectedKey,
      Body: Buffer.from('hello'),
      ContentType: 'image/png',
    });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(url).toBe(`${UPLOADS_URL_PREFIX}/${expectedKey}`);
  });

  it('remove deletes the object via DeleteObjectCommand', async () => {
    sendMock.mockResolvedValue({});

    await service.remove(`${UPLOADS_URL_PREFIX}/fixed-uuid.png`);

    expect(deleteObjectCommandCtor).toHaveBeenCalledWith({
      Bucket: 'my-bucket',
      Key: 'fixed-uuid.png',
    });
  });

  it('remove swallows errors from the S3 client (best-effort cleanup)', async () => {
    sendMock.mockRejectedValue(new Error('access denied'));

    await expect(
      service.remove(`${UPLOADS_URL_PREFIX}/fixed-uuid.png`),
    ).resolves.toBeUndefined();
  });

  it('getObject returns the stream and metadata for an existing object', async () => {
    const fakeStream = {} as never;
    sendMock.mockResolvedValue({
      Body: fakeStream,
      ContentType: 'image/png',
      ContentLength: 42,
      ETag: '"abc123"',
      LastModified: new Date('2026-01-01'),
    });

    const result = await service.getObject('fixed-uuid.png');

    expect(getObjectCommandCtor).toHaveBeenCalledWith({
      Bucket: 'my-bucket',
      Key: 'fixed-uuid.png',
    });
    expect(result).toEqual({
      stream: fakeStream,
      contentType: 'image/png',
      contentLength: 42,
      etag: 'abc123',
      lastModified: new Date('2026-01-01'),
    });
  });

  it('getObject returns null when the object is missing (NoSuchKey)', async () => {
    sendMock.mockRejectedValue({ name: 'NoSuchKey' });

    const result = await service.getObject('missing.png');

    expect(result).toBeNull();
  });

  it('getObject returns null when the object is missing (NotFound)', async () => {
    sendMock.mockRejectedValue({ name: 'NotFound' });

    const result = await service.getObject('missing.png');

    expect(result).toBeNull();
  });

  it('getObject rethrows unexpected errors', async () => {
    sendMock.mockRejectedValue(new Error('service unavailable'));

    await expect(service.getObject('fixed-uuid.png')).rejects.toThrow(
      'service unavailable',
    );
  });
});
