import { SdkErrorCode, SdkHttpError } from '@modelcontextprotocol/client';

export const refused = () =>
  Promise.reject(
    new SdkHttpError(SdkErrorCode.ClientHttpNotImplemented, 'refused', {
      status: 403,
    }),
  );
