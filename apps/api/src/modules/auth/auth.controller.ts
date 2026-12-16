import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  type AuthMeResponse,
  type CsrfTokenResponse,
  type OtpRequestResponse,
  type OtpVerifyResponse,
} from '@vyaparsetu/shared-types';
import { type Request, type Response } from 'express';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import {
  type RequestOtpDto,
  requestOtpDtoSchema,
  type VerifyOtpDto,
  verifyOtpDtoSchema,
} from './auth.dto';
import { type AuthenticatedUserContext, CsrfGuard, CurrentAuth, JwtAuthGuard } from './auth.guards';
import { AuthService, type RequestMetadata } from './auth.service';
import {
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  SessionTokensService,
} from './session-tokens.service';

function extractRequestMetadata(request: Request): RequestMetadata {
  const forwarded = request.headers['x-forwarded-for'];
  const forwardedIp =
    typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() || null : null;
  const ipAddress = forwardedIp ?? request.ip ?? null;
  const userAgentHeader = request.headers['user-agent'];
  const userAgent =
    typeof userAgentHeader === 'string' && userAgentHeader.length > 0
      ? userAgentHeader.slice(0, 500)
      : null;

  return { ipAddress, userAgent };
}

@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessionTokensService: SessionTokensService,
  ) {}

  @Get('csrf')
  getCsrfToken(@Res({ passthrough: true }) response: Response): CsrfTokenResponse {
    const csrfToken = this.sessionTokensService.generateOpaqueToken();
    response.cookie(CSRF_COOKIE_NAME, csrfToken, this.sessionTokensService.getCsrfCookieOptions());
    return { csrfToken };
  }

  @Post('otp/request')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestOtp(
    @Body(new ZodValidationPipe(requestOtpDtoSchema)) body: RequestOtpDto,
    @Req() request: Request,
  ): Promise<OtpRequestResponse> {
    return this.authService.requestOtp(body, extractRequestMetadata(request));
  }

  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  async verifyOtp(
    @Body(new ZodValidationPipe(verifyOtpDtoSchema)) body: VerifyOtpDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<OtpVerifyResponse> {
    const result = await this.authService.verifyOtp(body, extractRequestMetadata(request));
    this.setSessionCookies(response, result);
    return result.response;
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ sessionId: string }> {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const rawRefreshToken =
      typeof cookies?.[REFRESH_COOKIE_NAME] === 'string' ? cookies[REFRESH_COOKIE_NAME] : undefined;

    try {
      const result = await this.authService.refreshSession(
        rawRefreshToken,
        extractRequestMetadata(request),
      );
      this.setSessionCookies(response, result);
      return { sessionId: result.sessionId };
    } catch (error) {
      this.clearSessionCookies(response);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard, JwtAuthGuard)
  async logout(
    @CurrentAuth() auth: AuthenticatedUserContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ loggedOut: true }> {
    await this.authService.logout(auth, extractRequestMetadata(request));
    this.clearSessionCookies(response);
    return { loggedOut: true };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@CurrentAuth() auth: AuthenticatedUserContext): Promise<AuthMeResponse> {
    return this.authService.getMe(auth);
  }

  private setSessionCookies(
    response: Response,
    tokens: { accessToken: string; rawRefreshToken: string; csrfToken: string },
  ): void {
    response.cookie(
      ACCESS_COOKIE_NAME,
      tokens.accessToken,
      this.sessionTokensService.getAccessCookieOptions(),
    );
    response.cookie(
      REFRESH_COOKIE_NAME,
      tokens.rawRefreshToken,
      this.sessionTokensService.getRefreshCookieOptions(),
    );
    response.cookie(
      CSRF_COOKIE_NAME,
      tokens.csrfToken,
      this.sessionTokensService.getCsrfCookieOptions(),
    );
  }

  private clearSessionCookies(response: Response): void {
    response.clearCookie(
      ACCESS_COOKIE_NAME,
      this.sessionTokensService.getClearCookieOptions('/api'),
    );
    response.clearCookie(
      REFRESH_COOKIE_NAME,
      this.sessionTokensService.getClearCookieOptions('/api/v1/auth'),
    );
    response.clearCookie(CSRF_COOKIE_NAME, this.sessionTokensService.getClearCookieOptions('/'));
  }
}
