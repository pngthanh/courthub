import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import type { ErrorDefinition } from '../errors/error-definition';
import { ErrorResponseDto } from '../errors/error-response.dto';

/** One documented error of an endpoint. */
export interface ErrorExample {
  error: ErrorDefinition;
  /** When this error happens, shown in Swagger UI next to the example. */
  summary: string;
  details?: unknown;
}

const EXAMPLE_REQUEST_ID = '3f0c8f5e-2b1d-4b7a-9a43-7d0c2f1e9b6a';
const EXAMPLE_TIMESTAMP = '2027-01-05T10:00:00.000Z';

/**
 * Documents the errors of an endpoint: one response per HTTP status, with one named example per
 * error, each a complete body in the ErrorResponseDto format. The examples are built from the
 * same ErrorDefinition objects the code throws, so status, code and message match what a client
 * receives; test/auth.e2e-spec.ts also checks every published example.
 */
export function ApiErrorResponses(...examples: ErrorExample[]): MethodDecorator & ClassDecorator {
  const byStatus = new Map<number, ErrorExample[]>();
  for (const example of examples) {
    byStatus.set(example.error.status, [...(byStatus.get(example.error.status) ?? []), example]);
  }

  return applyDecorators(
    ...[...byStatus.entries()].map(([status, group]) =>
      ApiResponse({
        status,
        description: group.map((example) => example.summary).join(' · '),
        type: ErrorResponseDto,
        examples: Object.fromEntries(
          group.map(({ error, summary, details }) => [
            `${error.code} ${summary}`.slice(0, 80),
            {
              summary,
              value: {
                statusCode: status,
                code: error.code,
                message: error.message,
                ...(details !== undefined && { details }),
                requestId: EXAMPLE_REQUEST_ID,
                timestamp: EXAMPLE_TIMESTAMP,
              },
            },
          ]),
        ),
      }),
    ),
  );
}
