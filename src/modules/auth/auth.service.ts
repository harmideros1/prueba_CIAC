import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { v4 as uuid } from 'uuid';
import { User } from '../users/entities/user.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { OtpCode } from './entities/otp-code.entity';
import { OtpService } from './otp.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { UserStatus } from '../users/entities/user.entity';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepo: Repository<RefreshToken>,
    @InjectRepository(OtpCode)
    private readonly otpRepo: Repository<OtpCode>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly otpService: OtpService,
  ) {}

  async register(dto: RegisterDto) {
    // Validate uniqueness
    if (dto.email) {
      const existing = await this.userRepo.findOne({ where: { email: dto.email } });
      if (existing) throw new ConflictException('Email already registered');
    }
    if (dto.phone) {
      const existing = await this.userRepo.findOne({ where: { phone: dto.phone } });
      if (existing) throw new ConflictException('Phone already registered');
    }

    // Create user
    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = this.userRepo.create({
      ...dto,
      passwordHash,
      status: UserStatus.PENDING,
    });
    await this.userRepo.save(user);

    // Send verification OTP
    if (dto.email) {
      await this.otpService.sendEmailOtp(user.id, dto.email);
    } else if (dto.phone) {
      await this.otpService.sendSmsOtp(user.id, dto.phone);
    }

    return { message: 'Registration successful. Please verify your account.' };
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const user = dto.email
      ? await this.userRepo.findOne({ where: { email: dto.email } })
      : await this.userRepo.findOne({ where: { phone: dto.phone } });

    if (!user) throw new BadRequestException('User not found');

    const isValid = await this.otpService.validateOtp(
      user.id,
      dto.otp,
      dto.method,
    );

    if (!isValid) throw new BadRequestException('Invalid or expired OTP');

    // Mark verified
    if (dto.method === 'email') user.emailVerified = true;
    if (dto.method === 'sms') user.phoneVerified = true;
    user.status = UserStatus.ACTIVE;
    await this.userRepo.save(user);

    return this.generateTokens(user);
  }

  async login(dto: LoginDto) {
    const user = dto.email
      ? await this.userRepo.findOne({ where: { email: dto.email } })
      : await this.userRepo.findOne({ where: { phone: dto.phone } });

    if (!user) throw new UnauthorizedException('Invalid credentials');
    if (user.status === UserStatus.BANNED)
      throw new ForbiddenException('Account banned');
    if (user.status === UserStatus.SUSPENDED)
      throw new ForbiddenException('Account suspended');

    const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isPasswordValid) throw new UnauthorizedException('Invalid credentials');

    if (!user.emailVerified && !user.phoneVerified) {
      // Re-send OTP
      if (user.email) await this.otpService.sendEmailOtp(user.id, user.email);
      throw new UnauthorizedException('Please verify your account first');
    }

    return this.generateTokens(user);
  }

  async refreshTokens(refreshToken: string) {
    const tokenRecord = await this.refreshTokenRepo.findOne({
      where: { token: refreshToken, isRevoked: false },
      relations: ['user'],
    });

    if (!tokenRecord || tokenRecord.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    // Rotate refresh token (single-use)
    tokenRecord.isRevoked = true;
    await this.refreshTokenRepo.save(tokenRecord);

    return this.generateTokens(tokenRecord.user);
  }

  async logout(userId: string, refreshToken: string) {
    await this.refreshTokenRepo.update(
      { userId, token: refreshToken },
      { isRevoked: true },
    );
    return { message: 'Logged out successfully' };
  }

  async validateUser(userId: string): Promise<User | null> {
    return this.userRepo.findOne({
      where: { id: userId, status: UserStatus.ACTIVE },
    });
  }

  private async generateTokens(user: User) {
    const payload = { sub: user.id, role: user.role, status: user.status };

    const accessToken = this.jwtService.sign(payload);
    const refreshTokenValue = uuid();

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);

    await this.refreshTokenRepo.save({
      userId: user.id,
      token: refreshTokenValue,
      expiresAt,
      isRevoked: false,
    });

    return {
      accessToken,
      refreshToken: refreshTokenValue,
      expiresIn: 900, // 15 minutes
      user: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        profilePhotoUrl: user.profilePhotoUrl,
        rating: user.rating,
      },
    };
  }
}
