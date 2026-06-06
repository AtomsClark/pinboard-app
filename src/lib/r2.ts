/**
 * R2 type shim — narrows what we use so this file doesn't depend on the full
 * @cloudflare/workers-types package. Real R2 binding exposes much more.
 */

export interface R2HTTPMetadata {
  contentType?: string;
  cacheControl?: string;
}

export interface R2Object {
  body: ReadableStream;
  httpMetadata?: R2HTTPMetadata;
  size: number;
}

export interface R2Bucket {
  get(key: string): Promise<R2Object | null>;
  put(
    key: string,
    value: ArrayBuffer | ReadableStream | string,
    options?: { httpMetadata?: R2HTTPMetadata },
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}
