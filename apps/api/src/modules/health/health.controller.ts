import { Controller, Get, Header } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../../common/auth/public.decorator';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { HealthResponseDto } from './dto/health-response.dto';
import { HealthService } from './health.service';

@ApiTags('Health')
// Monitoring and the web app's status card call it without signing in.
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  // Health must always be measured live, never served from a cache or proxy.
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Check that the API and its database are working (API-01)' })
  @ApiOkResponse({ type: HealthResponseDto })
  @ApiServiceUnavailableResponse({
    type: ErrorResponseDto,
    example: {
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'A required dependency is unavailable',
      details: { checks: { database: { status: 'down' } } },
      requestId: '3f0c8f5e-2b1d-4b7a-9a43-7d0c2f1e9b6a',
      timestamp: '2026-12-13T05:23:53.263Z',
    },
    description: 'The database is unreachable; `details.checks` shows which check failed',
  })
  getHealth(): Promise<HealthResponseDto> {
    return this.healthService.check();
  }
}
