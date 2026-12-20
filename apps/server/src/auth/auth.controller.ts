import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';

@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('session')
  @Header('Cache-Control', 'no-store')
  async session(@Req() req: Request) {
    return {
      mode: this.auth.passwordMode ? 'password' : 'demo',
      username: this.auth.passwordMode
        ? await this.auth.authenticate(req)
        : null,
    };
  }

  @Post('login')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: { username?: unknown; password?: unknown },
  ) {
    const { username, token, maxAge } = await this.auth.login(req, body);
    res.cookie(this.auth.cookieName, token, {
      ...this.auth.cookieOptions,
      maxAge,
    });
    return { username };
  }

  @Post('logout')
  @Header('Cache-Control', 'no-store')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req);
    res.clearCookie(this.auth.cookieName, this.auth.cookieOptions);
  }
}
