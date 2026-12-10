import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

import { UsersService } from '../../users/users.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('jwt.secret'),
    });
  }

  /** `did`: the device, absent from tokens issued before it existed. */
  async validate(payload: { sub: string; iat?: number; did?: string }) {
    const user = await this.usersService.findById(payload.sub);
    if (!user || !user.isActive) {
      throw new UnauthorizedException();
    }
    // Sessions cut: every access token issued before is refused now, not when it expires
    const { sessionsRevokedAt, ...rest } = user;
    if (sessionsRevokedAt && Math.floor(sessionsRevokedAt.getTime() / 1000) > (payload.iat ?? 0)) {
      throw new UnauthorizedException();
    }
    return { ...rest, deviceId: payload.did };
  }
}
